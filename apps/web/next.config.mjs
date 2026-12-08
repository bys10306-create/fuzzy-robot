/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  transpilePackages: ['@faa/contracts', '@faa/domain'],
};

export default nextConfig;
