/**
 * Los límites por IP, en memoria del proceso, en ventanas de 10 minutos. Alcanzan para una sola instancia;
 * notifications y seller-agent tienen además los suyos.
 *
 * - El envío del formulario: 5.
 * - La captura anticipada (guardar, cambiar o retirar el teléfono antes de enviar): 20, aparte, para que no le
 *   gaste el cupo al envío.
 */

const windowMs = 10 * 60 * 1000;
const maxTrackedKeys = 10_000;

function limiter(maxPerWindow: number) {
  const hits = new Map<string, number[]>();

  function prune(now: number) {
    for (const [key, times] of hits) {
      if (times.every((at) => now - at >= windowMs)) hits.delete(key);
    }
  }

  /** Registra un intento y dice si entra en el límite. */
  return function allow(key: string, now = Date.now()): boolean {
    const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
    if (recent.length >= maxPerWindow) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > maxTrackedKeys) prune(now);
    return true;
  };
}

export const allowContact = limiter(5);
export const allowEarlyCapture = limiter(20);
