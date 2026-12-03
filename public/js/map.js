import { TERESINA_CENTER, formatMoney, isInPiauiRegion } from './geo.js';

let map = null;
let tileLayer = null;
let markersLayer = null;
let residenceMarker = null;
let routeLine = null;
let currentTheme = 'light';

const DEFAULT_TILES = {
  light: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
};

let activeTileUrls = Object.assign({}, DEFAULT_TILES);

export function initMap({ onSelectCompany, onRegionChange, theme = 'light', tileUrls = null }) {
  currentTheme = theme;
  if (tileUrls && tileUrls.light && tileUrls.dark) {
    activeTileUrls = tileUrls;
  }
  if (typeof L === 'undefined') {
    console.warn('Leaflet CDN indisponível.');
    return null;
  }

  map = L.map('map', {
    center: [TERESINA_CENTER.lat, TERESINA_CENTER.lng],
    zoom: 13,
    minZoom: 3,
    maxZoom: 19,
    zoomControl: false,
    fadeAnimation: true
  });

  L.control.zoom({ position: 'topright' }).addTo(map);

  tileLayer = L.tileLayer(activeTileUrls[currentTheme] || DEFAULT_TILES.light, {
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: 'abcd',
    minZoom: 3,
    maxZoom: 19,
    maxNativeZoom: 18,
    keepBuffer: 4,
    updateWhenIdle: false,
    updateWhenZooming: false
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);

  map.on('moveend', () => {
    const center = map.getCenter();
    if (onRegionChange) {
      onRegionChange(!isInPiauiRegion(center.lat, center.lng));
    }
  });

  map._onSelectCompany = onSelectCompany;
  return map;
}

export function setMapTheme(theme) {
  currentTheme = theme;
  if (!map || !tileLayer) return;
  tileLayer.setUrl(activeTileUrls[theme] || DEFAULT_TILES[theme]);
}

export function invalidateMapSize() {
  if (!map) return;
  setTimeout(() => map.invalidateSize(), 260);
}

export function centerMapOn(lat, lng, zoom = 13) {
  if (!map) return;
  map.setView([lat, lng], zoom, { animate: true });
}

export function updateResidenceMarker(baseLocation) {
  if (!map || !baseLocation) return;
  if (residenceMarker) {
    map.removeLayer(residenceMarker);
  }
  const icon = L.divIcon({
    className: 'map-pill-marker',
    html: `<div class="residence-pin" title="Minha Residência / Ponto Base"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
  residenceMarker = L.marker([baseLocation.lat, baseLocation.lng], { icon, zIndexOffset: 1000 })
    .addTo(map)
    .bindTooltip(`<strong>Minha Residência</strong><br>${baseLocation.label || 'Ponto Base'}`, { direction: 'top', offset: [0, -8] });
}

export function renderCompanyMarkers(companies, selectedId, baseLocation) {
  if (!map || !markersLayer) return;
  markersLayer.clearLayers();
  if (routeLine) {
    map.removeLayer(routeLine);
    routeLine = null;
  }

  companies.forEach((c) => {
    const isSelected = c.id === selectedId;
    const statusClass = c.hasOpenJobs ? 'open' : 'mapped';
    const tierClass = `tier-${c.profitabilityTier || 'medium'}`;
    const hourlyStr = Number(c.hourlyRate || 0).toFixed(2).replace('.', ',');
    const pillHtml = c.hasOpenJobs
      ? `<div class="airbnb-pill ${tierClass} ${statusClass} ${isSelected ? 'active' : ''}">${formatMoney(c.salaryGross)} • R$ ${hourlyStr}/h</div>`
      : `<div class="airbnb-pill ${tierClass} ${statusClass} ${isSelected ? 'active' : ''}"><span class="pill-dot"></span>${formatMoney(c.salaryGross)}</div>`;

    const icon = L.divIcon({
      className: 'map-pill-marker',
      html: pillHtml,
      iconSize: [135, 28],
      iconAnchor: [67, 14]
    });

    const marker = L.marker([c.lat, c.lng], {
      icon,
      zIndexOffset: isSelected ? 900 : (c.hasOpenJobs ? 300 : 100)
    });

    marker.on('click', () => {
      if (map._onSelectCompany) map._onSelectCompany(c.id);
    });

    marker.addTo(markersLayer);

    if (isSelected && baseLocation) {
      routeLine = L.polyline(
        [
          [baseLocation.lat, baseLocation.lng],
          [c.lat, c.lng]
        ],
        {
          color: '#0F4C81',
          weight: 2.5,
          dashArray: '6, 8',
          opacity: 0.78
        }
      ).addTo(map);
    }
  });
}
