# Elevation Studio

Elevation Studio implements *Auditing Aerial Elevation Models with Alternative Surfaces*. It uses the study's numerical implementation for footprint conservation, curvature minimisation, alternative surface construction and area-to-point regression kriging.

## Run on Windows

Double-click **Launch Studio.cmd**. This starts the local server and opens the app. If dependencies are missing, open a terminal in this folder and run `python -m pip install -r requirements.txt`. You can also run `python app.py` and open <http://127.0.0.1:8765/>.

The repository includes the small worked example, paper PDF and result archive under `study/`, so it runs without another checkout.

The launcher stores logs and the frozen checkpoint cache in `D:\ElevationStudioCache` when D: exists. Otherwise it uses the Windows user's local app data directory. The first custom-image run retrieves the pinned Depth Anything V2 Small checkpoint if it is missing. Inference uses CUDA when available and otherwise runs on CPU. Three.js and the font are bundled with their licences. The server uses loopback and stores up to six active scenes in memory.

## Reconstruct and audit

1. The demo opens **Solar-panel roof** in 3D. Choose **Neighbouring buildings** or **Three connected roofs** under **Example scene** to try the other screenshots. All three run through the custom-image workflow and show relative relief. Choose **Published metric example** to recompute the worked example from saved depth ranks and 196 coarse means. Its displayed base contrast should be 5.44 m, the alternative 2.00 m, and the added roughness 1.01 m.
2. Choose an automatic pair or select two regions on the map. Each region covers 16 × 16 working pixels. The contrast is the mean of A minus the mean of B. Set the cap and run the audit. Infeasibility applies to the surface family and shifts in the paper.
3. Compare the base, alternative, difference, coarse observations, and reference where available. The **3D** tab defaults to **Above local ground**. Choose **Absolute elevation · reconstruction** to see the original metric terrain and slope, or **Raw depth rank** to inspect the camera-relative input. The textured viewer offers orbit and first-person navigation on an independent flat base.
4. Use **Compute comparison methods** to add bilinear, terrain-only, one-gain, four-gain nominal and ATPRK layers. The ATPRK raster contains NoData outside the inner comparison area. Its 3D preview extends nearest valid edges at the border.
5. Export both elevation surfaces, the dimensionless rank, the audit JSON or a textured OBJ ZIP. TIFFs store numerical elevations. Custom metric exports retain the projected horizontal CRS and transform. Vertical datum and units come from the supplied DSM.

The interactive mesh uses all 512 × 512 height samples. Its aerial texture uses the source image or the matching GeoTIFF crop, up to 4096 pixels on the long edge. **Slope-aware texture** uses broad local color and directional shading on steep faces where overhead coverage is poor. **Original aerial drape** shows the photograph across the entire mesh. The bundled example has a 512 × 512 photograph. The OBJ download uses a lighter mesh with the aerial drape.

## Bring your own data

- **Relative mode.** Upload a PNG, JPEG, WebP or TIFF. It produces dimensionless depth rank and textured relief.
- **Metric mode.** Upload an RGB GeoTIFF and a matching single-band coarse DSM GeoTIFF. Use north-up rasters with the same projected metre CRS and vertical units in metres. The solver uses the central 16 × 16 coarse-cell window of the overlap, with 196 valid interior measurements and a one-cell border for registration candidates. RGB is resampled to a 512 × 512 working grid. The coarse cell values should represent area means. Reprojecting, vertical-datum conversion, larger-area tiling and selecting a different crop can be handled in GIS before import.

The two surfaces can choose different alignments. Their shifts and maximum footprint discrepancies are displayed separately. The **Study results** tab includes the French development and Dutch external evaluation results and links the reproduction archive.

### Inspect trees near structures

In **Above local ground**, **Modeled trees & buildings** is the default presentation view. It splits the woody mask at interior peaks, uses the local 90th-percentile relief as a crown height estimate, and builds deterministic trunks and branching foliage. Polygonal building footprints use a representative interior roof height and the aerial image as a roof texture. Roofs are modeled as flat sections; façade openings, branches, crown counts and ground obscured by objects are illustrative. The modeled view uses a flat local ground plane. **Canopy points** displays the selected image-colored samples at their estimated heights, and **Continuous relief** displays the source relief. Raster and mesh exports use the original study surfaces.

Choose **Inspect tree canopy** to see the vegetation footprint and a canopy-reduced preview. A [frozen FLAIR aerial land-cover checkpoint](https://huggingface.co/alanoix/segformer_b0_flair_one) scores the image in its original and horizontally mirrored orientations. The viewer averages tree evidence across both passes. For brushwood it requires agreement and a local green signal. Building and herbaceous scores limit extension into roofs and lawns. Teal marks areas interpolated from nearby likely ground. Amber marks areas with insufficient support, which appear blank in the canopy-reduced preview. The contrast inspector reports detected canopy overlap in the selected regions.

The vegetation footprint was compared with the deciduous, coniferous and brushwood annotations (classes 12–14) in the [IGN FLAIR-HUB toy dataset](https://huggingface.co/datasets/IGNF/FLAIR-HUB). On eight development tiles the pooled mask intersection-over-union changed from 93.5% to 93.4%. On eight additional tiles checked after setting the thresholds it changed from 60.9% to 75.6%, with recall increasing from 63.9% to 80.0%. One woody tile contributed most of the additional true positives. These checks measure footprint agreement. The viewer uses the existing height estimate at each displayed crown point.

The preview changes only detected canopy pixels. When there is enough nearby support, it uses a distance-weighted local estimate from likely ground pixels, excluding detected buildings. It cannot observe the ground under a canopy or recover a hidden roof. The original DSM, contrast audit and exports use the original paper method. The land-cover checkpoint download is cached alongside the depth model on D: when available.

### Interpret the above-ground view

The view uses visible likely ground from the frozen land-cover model to fit a robust ground trend. It subtracts that trend, with a local correction where supported, from the entire source raster. The land-cover mask guides the ground fit and the mesh stays connected through missed roof labels. Where grass or paving is scarce, the broader ground trend keeps the surface continuous and object heights are less certain. The RGB-only view uses relative relief with no metre scale. In metric mode the height is a DSM-derived estimate relative to inferred ground. TIFF and textured mesh downloads continue to expose the original study surfaces.
