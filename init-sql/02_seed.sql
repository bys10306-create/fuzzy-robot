-- Seed data for reference/lookup tables

-- Global fitness test benchmarks (shared across academies)
INSERT INTO fitness_test_type (name, unit, is_global, reference_data) VALUES
    ('Yo-Yo IR1', 'level', TRUE,
     '{"age_bands": {"14": {"p50": 15.2}, "15": {"p50": 16.4}, "16": {"p50": 17.8}, "17": {"p50": 18.6}, "18": {"p50": 19.4}, "19": {"p50": 20.1}}}'),
    ('30m Sprint', 'seconds', TRUE,
     '{"age_bands": {"14": {"p50": 4.55}, "15": {"p50": 4.40}, "16": {"p50": 4.25}, "17": {"p50": 4.15}, "18": {"p50": 4.05}, "19": {"p50": 3.98}}}'),
    ('Countermovement Jump', 'cm', TRUE,
     '{"age_bands": {"14": {"p50": 38}, "15": {"p50": 41}, "16": {"p50": 44}, "17": {"p50": 47}, "18": {"p50": 49}, "19": {"p50": 51}}}'),
    ('5-10-5 Agility', 'seconds', TRUE,
     '{"age_bands": {"14": {"p50": 4.9}, "15": {"p50": 4.7}, "16": {"p50": 4.6}, "17": {"p50": 4.5}, "18": {"p50": 4.4}, "19": {"p50": 4.3}}}'),
    ('Sit and Reach', 'cm', TRUE,
     '{"age_bands": {"14": {"p50": 8}, "15": {"p50": 9}, "16": {"p50": 10}, "17": {"p50": 11}, "18": {"p50": 12}, "19": {"p50": 12}}}'),
    ('Beep Test', 'shuttles', TRUE, NULL)
ON CONFLICT DO NOTHING;

-- Academy-scoped custom tests can be added by staff later.

-- Default positions catalog (for UI dropdowns)
CREATE TABLE IF NOT EXISTS position_catalog (
    code     VARCHAR(10) PRIMARY KEY,
    name_en  VARCHAR(40) NOT NULL,
    name_ar  VARCHAR(40) NOT NULL,
    line     VARCHAR(20) NOT NULL   -- GK|DEF|MID|FWD
);
INSERT INTO position_catalog VALUES
    ('GK', 'Goalkeeper', 'حارس مرمى', 'GK'),
    ('CB', 'Centre Back', 'قلب دفاع', 'DEF'),
    ('LB', 'Left Back', 'ظهير أيسر', 'DEF'),
    ('RB', 'Right Back', 'ظهير أيمن', 'DEF'),
    ('DM', 'Defensive Midfielder', 'وسط دفاعي', 'MID'),
    ('CM', 'Central Midfielder', 'وسط ميدان', 'MID'),
    ('AM', 'Attacking Midfielder', 'وسط هجومي', 'MID'),
    ('LW', 'Left Winger', 'جناح أيسر', 'FWD'),
    ('RW', 'Right Winger', 'جناح أيمن', 'FWD'),
    ('ST', 'Striker', 'مهاجم صريح', 'FWD')
ON CONFLICT DO NOTHING;

-- Sample academy + team + players for dev/testing
INSERT INTO academy (name, slug, country, city) VALUES
    ('Future Stars Academy', 'future-stars', 'SA', 'Riyadh')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO season (academy_id, name, start_date, end_date, is_current)
SELECT a.id, '2026/27', '2026-09-01', '2027-05-31', TRUE
FROM academy a WHERE a.slug = 'future-stars'
ON CONFLICT DO NOTHING;

INSERT INTO team (academy_id, season_id, name, age_group, gender, category)
SELECT a.id, s.id, 'U15 - Gold', 'U15', 'male', 'academy'
FROM academy a
JOIN season s ON s.academy_id = a.id
WHERE a.slug = 'future-stars'
ON CONFLICT DO NOTHING;

-- Sample players (10) with varied positions/ages
INSERT INTO player (academy_id, team_id, first_name, last_name, dob, nationality,
                    position_primary, foot, height_cm, weight_kg, jersey_number, status)
SELECT a.id, t.id,
       p.first_name, p.last_name, p.dob::date, 'SA', p.pos, p.foot,
       p.h, p.w, p.num, 'active'
FROM academy a
JOIN team t ON t.academy_id = a.id AND t.name = 'U15 - Gold'
CROSS JOIN (
    VALUES
        ('Ahmed', 'Alqahtani', '2011-04-12', 'GK', 'right', 172, 58, 1),
        ('Faisal', 'Alharbi',  '2011-01-05', 'CB', 'right', 168, 55, 4),
        ('Salem',  'Alotaibi',  '2011-06-23', 'CB', 'left',  170, 56, 5),
        ('Nasser', 'Alghamdi',  '2011-03-15', 'LB', 'left',  165, 52, 3),
        ('Omar',   'Almutairi', '2010-11-30', 'DM', 'right', 171, 57, 6),
        ('Yazeed', 'Alshammari','2011-02-18', 'CM', 'right', 169, 54, 8),
        ('Khalid', 'Alzahrani', '2010-09-09', 'AM', 'left',  168, 53, 10),
        ('Mansour','Alenezi',    '2011-07-01', 'LW', 'right', 166, 51, 11),
        ('Turki',  'Alqahtani', '2010-12-22', 'RW', 'left',  167, 52, 7),
        ('Saleh',  'Alhajri',   '2011-05-14', 'ST', 'right', 173, 59, 9)
) AS p(first_name, last_name, dob, pos, foot, h, w, num)
WHERE a.slug = 'future-stars'
ON CONFLICT DO NOTHING;
