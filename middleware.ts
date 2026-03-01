import { NextRequest, NextResponse } from 'next/server';

function getDeviceTarget(req: NextRequest): '/_mobile' | '/_tablet' | '/_web' {
  const url = req.nextUrl;
  const forced = url.searchParams.get('platform');
  if (forced === 'mobile') return '/_mobile';
  if (forced === 'tablet') return '/_tablet';
  if (forced === 'web') return '/_web';

  const ua = (req.headers.get('user-agent') || '').toLowerCase();

  const isIPad =
    ua.includes('ipad') ||
    // iPadOS 13+ can appear as Macintosh but still includes "Mobile"
    (ua.includes('macintosh') && ua.includes('mobile'));

  const isAndroid = ua.includes('android');
  const isAndroidTablet = isAndroid && !ua.includes('mobile');

  const isTablet =
    isIPad ||
    isAndroidTablet ||
    ua.includes('tablet') ||
    ua.includes('kindle') ||
    ua.includes('silk') ||
    ua.includes('playbook');

  const isMobile =
    !isTablet &&
    (ua.includes('mobi') ||
      ua.includes('iphone') ||
      ua.includes('ipod') ||
      (ua.includes('android') && ua.includes('mobile')));

  if (isTablet) return '/_tablet';
  if (isMobile) return '/_mobile';
  return '/_web';
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Ignore Next internals, APIs, public assets, and already-targeted routes.
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/_web') ||
    pathname.startsWith('/_mobile') ||
    pathname.startsWith('/_tablet') ||
    pathname === '/manifest.json' ||
    pathname === '/sw.js' ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    /\.[a-z0-9]+$/i.test(pathname) // any file extension
  ) {
    return NextResponse.next();
  }

  // Only handle the app routes we want to split per device.
  const isRoot = pathname === '/';
  const isLobby = pathname === '/lobby';
  const isRoom = pathname.startsWith('/room/');

  if (!isRoot && !isLobby && !isRoom) return NextResponse.next();

  const target = getDeviceTarget(req);

  const rewriteUrl = req.nextUrl.clone();
  rewriteUrl.pathname = isRoot ? `${target}` : `${target}${pathname}`;

  return NextResponse.rewrite(rewriteUrl);
}

export const config = {
  matcher: ['/', '/lobby', '/room/:path*'],
};
