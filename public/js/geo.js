export const TERESINA_CENTER = { lat: -5.0892, lng: -42.8016 };

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateCommute(distanceKm) {
  const d = Math.max(0.2, distanceKm);
  // Estimativas urbanas realistas considerando semaforos e paradas
  const walkMin = Math.round(d * 12.5);
  const busMin = Math.max(8, Math.round(d * 3.8 + 10));
  const carMin = Math.max(5, Math.round(d * 2.1 + 4));
  return {
    distanceKm: Number(d.toFixed(1)),
    walkLabel: walkMin >= 60 ? `${Math.floor(walkMin / 60)}h ${walkMin % 60}min` : `${walkMin} min`,
    busLabel: `${busMin} min`,
    carLabel: `${carMin} min`,
    walkMin,
    busMin,
    carMin
  };
}

export function isInPiauiRegion(lat, lng) {
  // Cobertura inicial Teresina + Grande Teresina / Piaui central
  const distFromThe = haversineKm(TERESINA_CENTER.lat, TERESINA_CENTER.lng, lat, lng);
  return distFromThe <= 75;
}

export function formatMoney(val) {
  const n = Number(val || 0);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
}

export function formatMoneyExact(val) {
  const n = Number(val || 0);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function maskCep(value) {
  const d = String(value || '').replace(/\D/g, '').slice(0, 8);
  if (d.length > 5) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return d;
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function tierLabel(tier) {
  if (tier === 'high') return 'Alta Rentabilidade';
  if (tier === 'medium') return 'Rentabilidade Média';
  return 'Baixa Rentabilidade';
}
