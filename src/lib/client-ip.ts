/** El IP del visitante: el primero de X-Forwarded-For, que arma el ingress. */
export function clientIp(requestHeaders: Headers): string | undefined {
  const forwarded = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || requestHeaders.get('x-real-ip')?.trim() || undefined;
}
