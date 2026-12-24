import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cloudscape ships modern ESM that Next.js has to compile.
  // See https://cloudscape.design/get-started/for-developers/using-cloudscape-components/
  transpilePackages: [
    "@cloudscape-design/components",
    "@cloudscape-design/component-toolkit",
  ],
};

export default nextConfig;
