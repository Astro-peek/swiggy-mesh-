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

  if (request.method === 'OPTIONS') {
    const preflight = new NextResponse(null, { status: 204 });
    preflight.headers.set('Access-Control-Allow-Origin', allowOrigin);
    preflight.headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
    preflight.headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    if (allowOrigin !== '*') {
      preflight.headers.set('Access-Control-Allow-Credentials', 'true');
    }
    preflight.headers.set('Access-Control-Max-Age', '86400');
    return preflight;
  }

  const response = NextResponse.next();
  response.headers.set('Access-Control-Allow-Origin', allowOrigin);
  response.headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS);
  response.headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
  if (allowOrigin !== '*') {
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  }
  return response;
}

export const config = {
  matcher: ['/api/v1/:path*'],
};
