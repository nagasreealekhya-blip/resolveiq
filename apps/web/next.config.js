const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: 'http://localhost:3000/api/:path*', // API runs on port 3000
      },
    ];
  },
  // other config options can be added here
};

module.exports = nextConfig;