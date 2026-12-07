"""واجهة رسومية (Tkinter) لأداة Academy Vision — فحص فيديوهات كرة القدم.

التشغيل:
    python gui.py

تختار فيديو بزرّ، تضبط الخيارات، تضغط "حلّل الفيديو"، فيجري التحليل في خيط
خلفي (لا تتجمّد الواجهة) ويُعرض جدول اللاعبين + التنبيهات. Tkinter مدمجة في
بايثون، فلا تحتاج تثبيتاً إضافياً (عدا opencv/ultralytics في requirements).
"""
from __future__ import annotations

import queue
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from analyze_video import _params, analyze


class AcademyVisionGUI:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        root.title("Academy Vision — فحص أداء كرة القدم")
        root.geometry("920x680")

        self._queue: queue.Queue = queue.Queue()   # رسائل من خيط التحليل
        self._worker: threading.Thread | None = None

        self._build_source_row()
        self._build_options_row()
        self._build_action_row()
        self._build_log()
        self._build_results()

        self.root.after(100, self._poll_queue)

    # -- بناء الواجهة -------------------------------------------------------

    def _build_source_row(self) -> None:
        frm = ttk.LabelFrame(self.root, text="مصدر الفيديو")
        frm.pack(fill="x", padx=10, pady=(10, 4))
        self.path_var = tk.StringVar()
        ttk.Entry(frm, textvariable=self.path_var).pack(
            side="left", fill="x", expand=True, padx=6, pady=8)
        ttk.Button(frm, text="اختر فيديو…", command=self._browse).pack(
            side="left", padx=6)

    def _build_options_row(self) -> None:
        frm = ttk.LabelFrame(self.root, text="الخيارات")
        frm.pack(fill="x", padx=10, pady=4)
        self.model_var = tk.StringVar(value="n")
        self.maxf_var = tk.IntVar(value=60)
        self.stride_var = tk.IntVar(value=3)
        self.start_var = tk.IntVar(value=0)

        def cell(label, widget):
            box = ttk.Frame(frm)
            box.pack(side="left", padx=10, pady=8)
            ttk.Label(box, text=label).pack()
            widget.pack()

        cell("النموذج (دقّة)", ttk.Combobox(
            frm, textvariable=self.model_var, values=["n", "s", "m", "l"],
            width=5, state="readonly"))
        cell("أقصى إطارات", ttk.Spinbox(
            frm, from_=10, to=1000, textvariable=self.maxf_var, width=7))
        cell("كل كم إطار", ttk.Spinbox(
            frm, from_=1, to=30, textvariable=self.stride_var, width=7))
        cell("إطار البداية", ttk.Spinbox(
            frm, from_=0, to=100000, textvariable=self.start_var, width=9))

    def _build_action_row(self) -> None:
        frm = ttk.Frame(self.root)
        frm.pack(fill="x", padx=10, pady=4)
        self.run_btn = ttk.Button(frm, text="▶ حلّل الفيديو", command=self._start)
        self.run_btn.pack(side="left")
        self.progress = ttk.Progressbar(frm, mode="indeterminate")
        self.progress.pack(side="left", fill="x", expand=True, padx=10)

    def _build_log(self) -> None:
        frm = ttk.LabelFrame(self.root, text="السجلّ")
        frm.pack(fill="x", padx=10, pady=4)
        self.log = tk.Text(frm, height=6, wrap="word")
        self.log.pack(fill="x", padx=6, pady=6)
        self.log.configure(state="disabled")

    def _build_results(self) -> None:
        frm = ttk.LabelFrame(self.root, text="النتائج")
        frm.pack(fill="both", expand=True, padx=10, pady=(4, 10))

        cols = ("player", "team", "avg", "max", "dist", "poss",
                "pass", "drib", "jump", "head", "shot")
        headers = ("لاعب", "فريق", "متوسط m/s", "أقصى m/s", "مسافة m", "حيازة%",
                   "تمرير", "مراوغة", "قفز", "راسيات", "تسديد")
        self.tree = ttk.Treeview(frm, columns=cols, show="headings", height=7)
        for c, h in zip(cols, headers):
            self.tree.heading(c, text=h)
            self.tree.column(c, width=78, anchor="center")
        self.tree.column("player", width=55)
        self.tree.pack(fill="both", expand=True, padx=6, pady=(6, 2))

        ttk.Label(frm, text="تنبيهات الإصابات (إنذار مبكر مساعِد — ليس تشخيصاً طبياً):"
                  ).pack(anchor="w", padx=6)
        self.alerts = tk.Text(frm, height=7, wrap="word")
        self.alerts.pack(fill="both", expand=True, padx=6, pady=(2, 6))
        self.alerts.configure(state="disabled")

    # -- منطق التشغيل -------------------------------------------------------

    def _browse(self) -> None:
        path = filedialog.askopenfilename(
            title="اختر فيديو",
            filetypes=[("فيديو", "*.mp4 *.mov *.avi *.mkv *.m4v"), ("الكل", "*.*")])
        if path:
            self.path_var.set(path)

    def _start(self) -> None:
        video = self.path_var.get().strip()
        if not video:
            messagebox.showwarning("تنبيه", "اختر فيديو أولاً.")
            return
        if self._worker and self._worker.is_alive():
            return

        self._clear_results()
        self.run_btn.configure(state="disabled")
        self.progress.start(12)
        self._log("بدء التحليل… (قد يستغرق وقتاً على CPU)")

        p = _params(video=video, model=self.model_var.get(),
                    max_frames=self.maxf_var.get(), stride=self.stride_var.get(),
                    start=self.start_var.get(), min_players=2)

        def work():
            try:
                rep = analyze(p, progress_cb=lambda m: self._queue.put(("log", m)))
                self._queue.put(("done", rep))
            except Exception as e:  # noqa: BLE001 — نعرض الخطأ في الواجهة
                self._queue.put(("error", str(e)))

        self._worker = threading.Thread(target=work, daemon=True)
        self._worker.start()

    def _poll_queue(self) -> None:
        """يُستدعى من الخيط الرئيسي دورياً لتحديث الواجهة من رسائل خيط التحليل."""
        try:
            while True:
                kind, payload = self._queue.get_nowait()
                if kind == "log":
                    self._log(payload)
                elif kind == "done":
                    self._finish(payload)
                elif kind == "error":
                    self._fail(payload)
        except queue.Empty:
            pass
        self.root.after(100, self._poll_queue)

    def _finish(self, rep: dict) -> None:
        self.progress.stop()
        self.run_btn.configure(state="normal")
        for tid, m in rep["players"].items():
            self.tree.insert("", "end", values=(
                tid, m.get("team") or "?",
                f"{m['avg_speed_mps']:.1f}", f"{m['max_speed_mps']:.1f}",
                f"{m['total_distance_m']:.1f}", f"{m['possession_pct']:.0f}",
                m["passes"], m["dribbles"], m["jumps"], m["headers"],
                f"{m['shots']} ({m['max_shot_speed_mps']:.0f})"))
        self._set_text(self.alerts, "\n".join(
            f"⚠ لاعب #{a['track_id']} [{a['type']}]: {a['message']}"
            for a in rep["alerts"]) or "لا تنبيهات.")
        ppm = rep.get("_ppm")
        self._log(f"✔ اكتمل — {rep['player_count']} لاعب، {rep['alert_count']} تنبيه"
                  f" | معايرة: {('%.1f بكسل/م' % ppm) if ppm else 'احتياطية'}")

    def _fail(self, msg: str) -> None:
        self.progress.stop()
        self.run_btn.configure(state="normal")
        self._log(f"✖ خطأ: {msg}")
        messagebox.showerror("خطأ في التحليل", msg)

    # -- أدوات واجهة --------------------------------------------------------

    def _clear_results(self) -> None:
        self.tree.delete(*self.tree.get_children())
        self._set_text(self.alerts, "")

    def _log(self, msg: str) -> None:
        self.log.configure(state="normal")
        self.log.insert("end", msg + "\n")
        self.log.see("end")
        self.log.configure(state="disabled")

    @staticmethod
    def _set_text(widget: tk.Text, text: str) -> None:
        widget.configure(state="normal")
        widget.delete("1.0", "end")
        widget.insert("1.0", text)
        widget.configure(state="disabled")


def main() -> None:
    root = tk.Tk()
    AcademyVisionGUI(root)
    root.mainloop()


if __name__ == "__main__":
    main()
