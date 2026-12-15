import { NextResponse } from 'next/server';

export function middleware(request) {
  const { pathname } = request.nextUrl;
  const cookieToken = request.cookies.get('auth_token')?.value;
  const bearerToken = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  const hasToken = Boolean(cookieToken || bearerToken);

  const isLoginPage = pathname === '/login';
  const isPublicApi =
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/pdfs') ||
    pathname.startsWith('/api/reminders/webhook');

  if (pathname.startsWith('/api/')) {
    if (!isPublicApi && !hasToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  if (!cookieToken && !isLoginPage) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  if (cookieToken && isLoginPage) {
    const dashboardUrl = new URL('/', request.url);
    return NextResponse.redirect(dashboardUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|assets/|fonts/).*)',
  ],
};
