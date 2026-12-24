import type { MetadataRoute } from 'next';
import { BRAND } from '@/lib/brand';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name, short_name: BRAND.shortName, description: BRAND.tagline,
    start_url: '/home', display: 'standalone', background_color: '#f9fafb', theme_color: '#f9fafb', lang: 'en-IN',
    icons: [{ src: '/logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
