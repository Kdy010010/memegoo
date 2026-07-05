/** @type {import('next').NextConfig} */
const nextConfig = {
  // 이미지 data URL을 본문으로 받으므로 API 바디 한도 확대
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // 모든 https 출처의 iframe 허용 (전체 URL 임베드 정책).
          // javascript:/data: 스킴 프레임은 여전히 차단됨
          {
            key: "Content-Security-Policy",
            value: "frame-src https:; object-src 'none'; base-uri 'self'",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};
export default nextConfig;
