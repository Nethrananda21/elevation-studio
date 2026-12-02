const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const labels = {
  rgb: 'Orthophoto', rank: 'Depth rank', base: 'Reconstruction', alternative: 'Alternative surface',
  difference: 'Alternative − reconstruction', coarse: 'Coarse footprints',
  'canopy-preview': 'Canopy-reduced preview', 'canopy-mask': 'Detected canopy',
  'above-ground': 'Above local ground',
};
const maps = [$('#left-map'), $('#right-map')];
const state = {scene:null, mode:'compare', pair:null, picking:false, cursor:[14,14],
  layers:['base','alternative'], mesh:null, meshLayer:null, renderIndex:0, pending:false};

function message(node, value = '', isError = false) {
  node.textContent = value;
  node.classList.toggle('error', isError);
}

async function api(path, options) {
  const response = await fetch(path, options);
  if (response.ok) return response.json();
  const info = await response.json().catch(() => ({}));
  throw new Error(info.error || `Request failed (${response.status}).`);
}
const post = (path, data) => api(path, data === undefined ? {method:'POST'} :
  {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
const sceneUrl = () => `/api/scene/${state.scene.id}`;
const formatted = (value, digits = 2) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const metres = (value) => Number.isFinite(value) ? `${formatted(value)} m` : '—';
const residual = (value) => Number.isFinite(value) ? `${value.toExponential(2)} m` : '—';
const percent = (value) => `${formatted(value*100,1)}%`;
const pairSame = (first, second) => JSON.stringify(first) === JSON.stringify(second);
const text = (id, value) => { $(id).textContent = value; };

function replaceOptions(select, options, active) {
  select.replaceChildren(...options.map(([key, label]) => new Option(label, key)));
  if (options.some(([key]) => key === active)) select.value = active;
}

function changePage(page) {
  for (const name of ['workspace', 'research']) $(`#${name}`).hidden = name !== page;
  $$('[data-page]').forEach((item) => item.classList.toggle('nav-selected', item.dataset.page === page));
  state.mesh?.visible(page === 'workspace' && state.mode === 'mesh');
}

function newScene(scene) {
  state.scene = scene;
  $('#import-panel').hidden = true;
  $('#scene-results').hidden = false;
  state.pair = scene.audit?.pair || null;
  state.mode = 'compare';
  state.layers = scene.metric ? ['base','alternative'] : ['rgb','rank'];
  state.meshLayer = 'above-ground';
  state.coverJob = null;
  state.picking = false;
  $('#cap').value = 2;
  $('#control-results').replaceChildren();
  render();
  changePage('workspace');
  $('#scene-title').focus();
}

function render() {
  const {scene} = state;
  if (!scene) return;
  const {audit, metric, geo} = scene;
  text('#scene-title', scene.name);
  text('#scene-kind', metric ? 'CUSTOM SCENE · METRIC' : 'CUSTOM SCENE · RELATIVE');
  text('#scene-description', metric ? 'The central observation window from your aerial image and coarse DSM.' :
    'Relative relief from the frozen depth model.');
  text('#k0-label', metric ? 'Reconstructed contrast' : 'Mean depth rank');
  text('#k0', metric ? metres(audit.base.contrast) : '0.50');
  text('#k1', metric && audit.status === 'infeasible' ? 'Infeasible' : metres(audit?.alternative?.contrast));
  text('#k2', metric && audit.status === 'infeasible' ? '∞' : metres(audit?.margin));
  text('#k3', metric ? '196' : 'Image only');
  text('#audit-badge', metric ? (audit.status === 'feasible' ? 'Feasible' : 'Infeasible') : 'Relative only');
  $('#audit-badge').classList.toggle('warn', metric && audit.status === 'infeasible');
  $('#metric-tools').hidden = !metric;
  $('#relative-hint').hidden = metric;
  renderInspection();
  if (metric) renderAudit();
  text('#scene-meta', [
    '512 × 512 working grid',
    metric ? `${formatted(geo.width, 1)} × ${formatted(geo.depth, 1)} m` : 'Dimensionless depth rank',
    geo.crs || (metric ? 'Local metric coordinates' : ''),
  ].filter(Boolean).join(' · '));
  renderExports();
  renderViewer();
}

function renderInspection() {
  const {canopy, metric} = state.scene;
  text('#canopy', canopy ? 'Show canopy preview' : 'Inspect tree canopy');
  text('#canopy-note', canopy ? `${percent(canopy.tree_fraction)} detected canopy · teal indicates interpolated ground · amber indicates no nearby support` :
    'Compare the surface with a canopy-reduced preview.');
  const fractions = canopy?.pair_fractions;
  $('#canopy-warning').hidden = !metric || !fractions?.some(value => value > 0);
  if (fractions) text('#canopy-warning', `Detected canopy covers ${percent(fractions[0])} of A and ${percent(fractions[1])} of B. This contrast may include tree height.`);
}

function renderAudit() {
  const {scene} = state;
  const audit = scene.audit;
  const index = scene.pairs.findIndex(pair => pairSame(pair, state.pair));
  const options = scene.pairs.map((_, i) => [String(i), `Automatic pair ${i+1}`]);
  options.push(['custom', 'Custom regions']);
  replaceOptions($('#pair'), options, index < 0 ? 'custom' : String(index));
  $('#pick-hint').hidden = !state.picking;
  $('#pick').textContent = state.picking ? 'Cancel region selection' : 'Pick regions on map';
  const values = [
    ['Base A / B', `${formatted(audit.base.high)} / ${formatted(audit.base.low)} m`],
    ['Alternative A / B', audit.alternative ? `${formatted(audit.alternative.high)} / ${formatted(audit.alternative.low)} m` : '—'],
    ['Base roughness', metres(audit.base.roughness)],
    ['Alternative roughness', metres(audit.alternative?.roughness)],
    ['Max footprint residual · base', residual(audit.base.residual)],
    ['Max footprint residual · alt.', residual(audit.alternative?.residual)],
    ['Shift · base / alt.', `${audit.base.shift.join(', ')} / ${audit.alternative?.shift.join(', ') || '—'} px`],
  ];
  $('#audit-details').replaceChildren(...values.map(([key, value]) => {
    const item = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = key;
    const dd = document.createElement('dd');
    dd.textContent = value;
    item.append(dt, dd);
    return item;
  }));
}

function url(kind, layer) {
  return `${sceneUrl()}/${kind}/${encodeURIComponent(layer)}?v=${state.scene.revision}`;
}

function renderExports() {
  const {scene} = state;
  const items = [
    [url('export', 'rank'), 'Depth rank TIFF'],
    [`${sceneUrl()}/meshes.zip`, 'Original textured meshes ZIP'],
  ];
  if (scene.metric) {
    items.unshift([url('export', 'base'), scene.geo.crs ? 'Reconstruction GeoTIFF' : 'Reconstruction TIFF']);
    if (scene.audit.alternative) items.splice(1, 0, [url('export','alternative'), scene.geo.crs ? 'Alternative GeoTIFF' : 'Alternative TIFF']);
    items.push([`${sceneUrl()}/audit.json`, 'Audit JSON']);
  }
  $('#exports').replaceChildren(...items.map(([href, label]) => {
    const link = document.createElement('a');
    link.className = 'export';
    link.href = href;
    link.textContent = `${label} ↓`;
    return link;
  }));
}

function drawSelections() {
  const {scene, pair, picking} = state;
  maps.forEach(map => {
    map.classList.toggle('picking', picking);
    const marks = (scene?.metric && pair ? pair : []).map(([row, col], index) => {
      const mark = document.createElement('span');
      mark.className = `selection ${index ? 'second' : ''}`;
      mark.style.cssText = `top:${(2+row)*3.125}%;left:${(2+col)*3.125}%;width:3.125%;height:3.125%`;
      mark.textContent = index ? 'B' : 'A';
      return mark;
    });
    if (picking && (map === document.activeElement)) {
      const mark = document.createElement('span');
      const [row,col] = state.cursor;
      mark.className = 'selection cursor';
      mark.style.cssText = `top:${(2+row)*3.125}%;left:${(2+col)*3.125}%;width:3.125%;height:3.125%;border-style:dotted;background:transparent`;
      marks.push(mark);
    }
    map.querySelector('.overlay').replaceChildren(...marks);
  });
}

function renderViewer() {
  const {scene, mode} = state;
  if (!scene) return;
  $$('.segmented button').forEach(button => {
    button.classList.toggle('chosen', button.dataset.mode === mode);
    button.setAttribute('aria-pressed', button.dataset.mode === mode);
  });
  $('#maps').hidden = mode === 'mesh';
  $('#maps').classList.toggle('single', mode !== 'compare');
  $('#mesh-panel').hidden = mode !== 'mesh';
  $('#map-legend').hidden = mode === 'mesh';
  state.mesh?.visible(mode === 'mesh');
  if (mode === 'mesh') {
    const options = [['above-ground', labels['above-ground']], ...scene.views
      .filter(key => !['difference','coarse','above-ground'].includes(key))
      .map(key => [key, key === 'rank' ? 'Raw depth rank' : key === 'base' ? 'Absolute elevation · reconstruction' : labels[key] || key])];
    replaceOptions($('#mesh-layer'), options, state.meshLayer);
    state.meshLayer = $('#mesh-layer').value;
    renderMesh();
    return;
  }
  const rasterOptions = [...new Set(['rgb', ...scene.views.filter(key => key !== 'above-ground'), ...(scene.metric ? ['alternative'] : []),
    ...(scene.canopy ? ['canopy-mask'] : [])])]
    .map(key => [key, labels[key] || key]);
  const layers = mode === 'compare' ? state.layers : [mode === 'rgb' ? 'rgb' : 'rank'];
  maps.forEach((map, index) => {
    const key = layers[index];
    if (!key) return;
    const select = index ? $('#right-layer') : $('#left-layer');
    replaceOptions(select, rasterOptions, key);
    select.disabled = mode !== 'compare';
    const img = map.querySelector('img');
    const none = map.querySelector('.empty-map');
    const exists = key === 'rgb' || (key === 'canopy-mask' && scene.canopy) || scene.views.includes(key);
    none.hidden = exists;
    img.hidden = !exists;
    map.style.aspectRatio = scene.metric ? '1' : `${scene.geo.width} / ${scene.geo.depth}`;
    if (!exists) none.textContent = key === 'alternative' ? 'No surface meets this contrast cap within the current model.' : 'View unavailable.';
    else {
      const src = url('image', key);
      if (img.getAttribute('src') !== src) img.src = src;
      img.alt = labels[key] || key;
    }
  });
  const isDiff = layers.includes('difference');
  const isCanopy = layers.includes('canopy-preview') || layers.includes('canopy-mask');
  const isRank = mode === 'depth' || !scene.metric || layers.includes('rank');
  const mixed = layers.some(key => key !== 'rank' && key !== 'rgb');
  const hideScale = mode === 'rgb';
  const scale = hideScale ? ['', ''] : isRank && !mixed ? ['0','1'] : isDiff ? ['Lower','Higher'] : scene.scale.map(metres);
  text('#minimum', scale[0]); text('#maximum', scale[1]);
  const legend = $('.legend>div:first-child');
  legend.style.visibility = hideScale ? 'hidden' : 'visible';
  $('.spectrum').style.background = isDiff ? 'linear-gradient(90deg,#1e3abb,#e9edee,#973013)' : '';
  $('.map-key').style.visibility = scene.metric ? 'visible' : 'hidden';
  text('#scale-note', hideScale ? 'RGB orthophoto' : isDiff ? 'Difference layer · centred at zero' :
    isCanopy ? 'Canopy preview · interpolation only' :
    isRank ? (mixed ? 'Depth rank uses its own 0–1 scale' : 'Depth rank · dimensionless') : 'Shared elevation scale');
  drawSelections();
}

async function renderMesh() {
  const serial = ++state.renderIndex;
  const key = state.meshLayer;
  const host = $('#mesh-view');
  const datum = $('#mesh-datum');
  const current = () => serial === state.renderIndex && state.mode === 'mesh';
  const separateCrowns = key === 'above-ground' && $('#foliage').value === 'points';
  const modeled = key === 'above-ground' && $('#foliage').value === 'objects';
  $('#foliage').hidden = key !== 'above-ground';
  $('#mesh-texture').hidden = modeled;
  state.mesh?.visible(false);
  host.hidden = true;
  message(datum, key === 'above-ground' ? 'Estimating a local ground reference…' : 'Loading surface…');
  try {
    if (key === 'above-ground') {
      await inspectGround();
      if (!current()) return;
      const {ground, metric} = state.scene;
      if (ground.reason) {
        message(datum, `${ground.reason} Select ${metric ? 'Absolute elevation' : 'Raw depth rank'} to inspect the original surface.`);
        return;
      }
      const units = metric ? 'Estimated metres above local ground' : 'Relative object relief above local ground · no metre scale';
      const weak = ground.weak_ground_fraction > 0 ? ' · less certain where visible ground is sparse' : '';
      message(datum, units + weak);
    } else {
      message(datum, key === 'rank' ? 'Raw camera-relative depth rank · dimensionless' :
        key === 'canopy-preview' ? 'Canopy-reduced surface · near-ground interpolation and unsupported gaps' :
        'Absolute surface elevation · includes terrain slope');
    }
    host.hidden = false;
    if (!state.mesh) {
      const {TerrainView} = await import('./terrain.js');
      if (!current()) return;
      state.mesh = new TerrainView(host);
    }
    if (modeled) {
      const data = await api(sceneUrl() + '/objects');
      if (!current()) return;
      if (data.trees.length || data.buildings.length) {
        await state.mesh.setObjects(data,state.scene.geo,url('image','texture'),url('image','object-ground'),
          $('#exaggeration').value,!state.scene.metric,serial);
        if (current()) datum.textContent += ' · ' + data.trees.length + ' modeled crowns · ' + data.buildings.length +
          ' building outlines · branches, façade details and hidden ground are illustrative';
        return;
      }
      datum.textContent += ' · no supported object outlines; showing continuous relief';
      $('#mesh-texture').hidden = false;
    }
    const [response, vegetation] = await Promise.all([
      fetch(url('height', key) + '&detail=native'),
      separateCrowns ? fetch(sceneUrl() + '/foliage') : null,
    ]);
    if (!response.ok) {
      const info = await response.json().catch(() => ({}));
      throw new Error(info.error || 'Could not load the elevation grid.');
    }
    const side = Number(response.headers.get('X-Grid-Side'));
    const height = new Float32Array(await response.arrayBuffer());
    if (side < 2 || height.length !== side*side) throw new Error('Incomplete elevation grid.');
    if (vegetation && !vegetation.ok) throw new Error('Could not load the vegetation layer.');
    const foliage = vegetation ? new Uint8Array(await vegetation.arrayBuffer()) : null;
    if (foliage && foliage.length !== 4*side*side) throw new Error('Incomplete vegetation layer.');
    if (!current()) return;
    state.mesh.setAppearance($('#mesh-texture').value);
    const texture = key === 'canopy-preview' ? 'canopy-texture' : 'texture';
    const relative = !state.scene.metric || key === 'rank';
    await state.mesh.setSurface({side, height, foliage}, state.scene.geo, url('image',texture), $('#exaggeration').value,
      relative, serial);
    if (current() && foliage) {
      const hasCrowns = foliage.some((v,i) => (i%4 === 3) && (v & 4));
      datum.textContent += hasCrowns ? ' · crown points show estimated foliage tops; ground beneath is inferred where supported' :
        ' · no elevated woody canopy detected';
    }
  } catch (error) {
    if (current()) {
      host.hidden = true;
      message(datum, `3D viewer: ${error.message}`, true);
    }
  }
}

async function inspectGround() {
  const {id, ground} = state.scene;
  if (ground) return;
  if (state.coverJob?.id !== id) {
    state.coverJob = {id, result:post(`${sceneUrl()}/ground`)};
  }
  const job = state.coverJob;
  try {
    const result = await job.result;
    if (state.scene.id !== id) return;
    const layers = result.views.filter(key => ['canopy-preview','above-ground'].includes(key));
    state.scene = {...state.scene, canopy:result.canopy, ground:result.ground,
      revision:Math.max(result.revision, state.scene.revision), views:[...new Set([...state.scene.views, ...layers])]};
    renderInspection();
    const select = $('#mesh-layer');
    if (state.mode === 'mesh' && ![...select.options].some(option => option.value === 'canopy-preview')) {
      select.add(new Option(labels['canopy-preview'], 'canopy-preview'));
    }
  } finally {
    if (state.coverJob === job) state.coverJob = null;
  }
}

function setPending(pending) {
  state.pending = pending;
  for (const selector of ['#controls', '#audit-form button', '#pick', '#canopy', '#import-button', '#import-form [name=image]', '#import-form [name=coarse]']) {
    $(selector).disabled = pending;
  }
}

async function action(handler, waiting) {
  if (state.pending) return;
  setPending(true);
  message($('#status'), waiting);
  try {
    await handler();
    message($('#status'));
  } catch (error) {
    message($('#status'), error.message, true);
  } finally {
    setPending(false);
  }
}

async function runAudit() {
  if (state.pair?.length !== 2 || !$('#audit-form').reportValidity()) return;
  await action(async () => {
    state.scene = await post(`${sceneUrl()}/audit`, {pair:state.pair, cap:Number($('#cap').value)});
    state.pair = state.scene.audit.pair;
    render();
  }, 'Solving the capped surface and checking footprint residuals…');
}

function choosePoint(point) {
  if (!state.picking || state.pending || point.some(n => n < 0 || n > 27)) return;
  if (state.pair.length === 1 && pairSame(state.pair[0], point)) return;
  state.pair.push(point);
  if (state.pair.length === 2) {
    state.picking = false;
    renderAudit();
    runAudit();
  } else {
    text('#pick-hint','Region A set. Choose a distinct region B.');
  }
  drawSelections();
}

$$('[data-page]').forEach(button => button.addEventListener('click', () => changePage(button.dataset.page)));
$$('.segmented button').forEach(button => button.addEventListener('click', () => {
  state.mode = button.dataset.mode;
  if (state.mode !== 'mesh') ++state.renderIndex;
  renderViewer();
}));
$('#left-layer').addEventListener('change', event => { state.layers[0] = event.target.value; renderViewer(); });
$('#right-layer').addEventListener('change', event => { state.layers[1] = event.target.value; renderViewer(); });
$('#mesh-layer').addEventListener('change', event => { state.meshLayer = event.target.value; renderMesh(); });
$('#mesh-texture').addEventListener('change', event => state.mesh?.setAppearance(event.target.value));
$('#foliage').addEventListener('change', renderMesh);
$('#exaggeration').addEventListener('input', event => state.mesh?.setScale(Number(event.target.value)));
$('#reset-camera').addEventListener('click', () => state.mesh?.reset());
$('#camera-mode').addEventListener('click', () => {
  if (!state.mesh) return;
  const fly = state.mesh.toggleFly();
  text('#camera-mode', fly ? 'Orbit navigation' : 'Fly navigation');
  text('#mesh-help', fly ? 'Click the scene for mouse look. Use W/A/S/D to fly, Q/E to descend/ascend, Esc to release.' :
    'Drag to orbit, right-drag to pan, and scroll to zoom.');
});
$('#pair').addEventListener('change', event => {
  if (event.target.value === 'custom') {
    beginPicking();
    return;
  }
  state.pair = state.scene.pairs[Number(event.target.value)];
  state.picking = false;
  runAudit();
});
$('#audit-form').addEventListener('submit', event => { event.preventDefault(); runAudit(); });

function beginPicking() {
  if (state.picking) return;
  state.mode = 'compare';
  state.layers[0] = 'rgb';
  state.picking = true;
  state.pair = [];
  render();
  maps[0].focus();
  drawSelections();
  text('#pick-hint','Pick A then B inside the dashed boundary. You can also use arrow keys and Enter.');
}
$('#pick').addEventListener('click', () => {
  if (state.picking) {
    state.picking = false;
    state.pair = state.scene.audit.pair;
    render();
  } else beginPicking();
});
maps.forEach(map => {
  map.addEventListener('click', event => {
    const box = map.getBoundingClientRect();
    choosePoint([Math.floor(32*(event.clientY-box.top)/box.height)-2,
      Math.floor(32*(event.clientX-box.left)/box.width)-2]);
  });
  map.addEventListener('keydown', event => {
    if (!state.picking) return;
    const delta = {ArrowUp:[-1,0], ArrowDown:[1,0], ArrowLeft:[0,-1], ArrowRight:[0,1]}[event.key];
    if (delta) {
      event.preventDefault();
      state.cursor = state.cursor.map((coord, i) => Math.max(0, Math.min(27, coord+delta[i])));
      drawSelections();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choosePoint(state.cursor.slice());
    }
  });
});
$('#controls').addEventListener('click', () => action(async () => {
  state.scene = await post(`${sceneUrl()}/controls`);
  render();
  const box = $('#control-results');
  box.replaceChildren();
  const summary = document.createElement('p');
  summary.className = 'description';
  summary.textContent = 'Comparison layers are ready in the surface selectors.';
  box.append(summary);
}, 'Computing the reconstruction controls and area-to-point kriging…'));

$('#canopy').addEventListener('click', () => {
  if (!state.scene) return;
  action(async () => {
    if (!state.scene.canopy) await inspectGround();
    if (state.mode === 'mesh') state.meshLayer = 'canopy-preview';
    else {
      state.mode = 'compare';
      state.layers = ['canopy-mask','canopy-preview'];
    }
    render();
  }, 'Identifying tree canopy and checking the surrounding ground…');
});

const imageInput = $('#import-form [name=image]');
const dropZone = $('#image-drop');
$('#open-import').addEventListener('click', () => {
  changePage('workspace');
  $('#import-panel').hidden = false;
  $('#import-panel').scrollIntoView({block:'nearest'});
  imageInput.focus();
});

function showSelectedImage() {
  text('#selected-image', imageInput.files[0]?.name || '');
  message($('#import-status'));
}

imageInput.addEventListener('change', showSelectedImage);
dropZone.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = state.pending ? 'none' : 'copy';
  dropZone.classList.toggle('is-dragging', !state.pending);
});
dropZone.addEventListener('dragleave', event => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-dragging');
});
dropZone.addEventListener('drop', event => {
  event.preventDefault();
  dropZone.classList.remove('is-dragging');
  if (state.pending) return;
  const files = event.dataTransfer.files;
  if (files.length !== 1) {
    message($('#import-status'), 'Drop one aerial image at a time.', true);
    return;
  }
  imageInput.files = files;
  showSelectedImage();
});

$('#import-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (state.pending) return;
  const form = event.currentTarget;
  const body = new FormData(form);
  message($('#status'));
  setPending(true);
  text('#import-button', 'Reconstructing…');
  message($('#import-status'), 'Processing your image. The first reconstruction can take longer while the depth model loads.');
  try {
    newScene(await api('/api/scene', {method:'POST', body, signal:AbortSignal.timeout(120000)}));
    form.reset();
    form.querySelector('details').open = false;
    showSelectedImage();
  } catch (error) {
    const detail = error.name === 'TimeoutError' ? 'Reconstruction took more than two minutes. You can retry with the selected image.' : error.message;
    message($('#import-status'), detail, true);
  } finally {
    text('#import-button', 'Reconstruct scene');
    setPending(false);
  }
});
