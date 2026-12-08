/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The shared package is plain ESM JavaScript, so Next must transpile it.
  transpilePackages: ['@orbit/shared'],
  // Native modules must stay outside the bundler and load from node_modules.
  serverExternalPackages: ['better-sqlite3', 'sharp'],
};

export default nextConfig;
