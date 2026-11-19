/* The complete geographic figure remains readable without this enhancement. */
for (const map of document.querySelectorAll('[data-map]')) {
  const controls = map.querySelector('.fn-map-controls');
  const title = map.querySelector('[data-map-detail-title]');
  const text = map.querySelector('[data-map-detail-text]');
  const buttons = [...map.querySelectorAll('[data-map-area]')];
  const areas = new Map(buttons.map(button => [button.dataset.mapArea, button]));
  let pinned = null;

  const show = id => {
    const button = areas.get(id);
    title.textContent = button ? button.dataset.mapLabel : map.dataset.mapTitle;
    text.textContent = button ? button.dataset.mapDetail : map.dataset.mapOverview;
    map.querySelectorAll('[data-map-region]').forEach(region => region.classList.toggle('is-active', region.dataset.mapRegion === id));
    buttons.forEach(item => item.setAttribute('aria-pressed', String(item.dataset.mapArea === pinned)));
    map.dataset.mapActive = id || '';
  };
  const select = id => {
    pinned = pinned === id ? null : id;
    show(pinned);
  };

  for (const button of buttons) {
    button.addEventListener('focus', () => show(button.dataset.mapArea));
    button.addEventListener('pointerenter', () => { if (!pinned) show(button.dataset.mapArea); });
    button.addEventListener('click', () => select(button.dataset.mapArea));
  }
  controls.addEventListener('focusout', event => { if (!controls.contains(event.relatedTarget)) show(pinned); });
  controls.addEventListener('pointerleave', () => { if (!controls.contains(document.activeElement)) show(pinned); });
  map.querySelectorAll('.fn-map-svg').forEach(svg => {
    svg.addEventListener('pointerover', event => {
      const region = event.target.closest('[data-map-region]');
      if (region && !pinned) show(region.dataset.mapRegion);
    });
    svg.addEventListener('pointerleave', () => show(pinned));
    svg.addEventListener('click', event => {
      const region = event.target.closest('[data-map-region]');
      if (region) select(region.dataset.mapRegion);
    });
  });
  map.addEventListener('keydown', event => {
    if (event.key === 'Escape') { pinned = null; show(null); }
  });
  controls.hidden = false;
  map.querySelector('[data-map-help]').hidden = false;
  map.classList.add('is-interactive');
}
