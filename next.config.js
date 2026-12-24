/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The app shows logos with plain <img> tags, so the built-in image
  // resizer (/_next/image) is never needed. Switching it off closes an
  // address that has had several serious security holes.
  images: { unoptimized: true },
  // `npm run lint` is run on its own; a style warning must never stop a
  // deploy.
  eslint: { ignoreDuringBuilds: true },
};

module.exports = nextConfig;
