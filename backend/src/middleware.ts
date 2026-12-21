import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS =
  'Content-Type, Authorization, X-Razorpay-Signature, X-Requested-With';

export function middleware(request: NextRequest) {
  const origin = request.headers.get('origin') ?? '';
  const configuredOrigin = process.env.ALLOWED_ORIGIN;
  const allowOrigin = configuredOrigin
    ? origin === configuredOrigin
      ? origin
      : configuredOrigin
    : origin || '*';

  const applySecurityHeaders = (res: NextResponse) => {
    res.headers.set('Access-Control-Allow-Origin', allowOrigin);
    res.headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
    res.headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    res.headers.set('Vary', 'Origin');
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Referrer-Policy', 'no-referrer');
    if (process.env.NODE_ENV === 'production') {
      res.headers.set(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains'
      );
    }
    if (allowOrigin !== '*') {
      res.headers.set('Access-Control-Allow-Credentials', 'true');
    }
    return res;
  };

  if (request.method === 'OPTIONS') {
    const preflight = applySecurityHeaders(new NextResponse(null, { status: 204 }));
    preflight.headers.set('Access-Control-Max-Age', '86400');
    return preflight;
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/api/v1/:path*', '/api/health'],
};
