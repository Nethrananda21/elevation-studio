"""Presentation geometry derived from a frozen land-cover mask and local relief."""
import cv2
import numpy as np
from scipy.ndimage import binary_propagation, distance_transform_edt, find_objects, gaussian_filter, label, maximum_filter


def building_outlines(mask, relief):
    binary = cv2.morphologyEx(mask.astype("uint8"), cv2.MORPH_CLOSE, np.ones((3, 3), "uint8"))
    contours, hierarchy = cv2.findContours(binary, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    buildings = []
    painted = np.zeros_like(binary)
    for i, contour in enumerate(contours):
        if hierarchy[0, i, 3] >= 0 or cv2.contourArea(contour) < 90:
            continue
        rect = cv2.minAreaRect(contour)
        rect_area = max(1., rect[1][0]*rect[1][1])
        outer = cv2.approxPolyDP(contour, max(1.5, .009*cv2.arcLength(contour, True)), True)
        if cv2.contourArea(contour)/rect_area > .91:
            outer = cv2.boxPoints(rect).round().astype("int32")
        rings = [outer.reshape(-1, 2)]
        child = hierarchy[0, i, 2]
        while child >= 0:
            if cv2.contourArea(contours[child]) > 36:
                hole = cv2.approxPolyDP(contours[child], 1.5, True).reshape(-1, 2)
                if len(hole) >= 3:
                    rings.append(hole)
            child = hierarchy[0, child, 0]
        if len(rings[0]) < 3:
            continue
        footprint = np.zeros_like(binary)
        cv2.fillPoly(footprint, rings, 1)
        core = cv2.erode(footprint, np.ones((5,5), "uint8")).astype(bool) & mask
        if not core.any():
            continue
        top = float(np.percentile(relief[core], 65))
        if top <= 0:
            continue
        buildings.append(dict(rings=[r.clip(0, mask.shape[0]-1).tolist() for r in rings], height=top))
        painted |= footprint
    return buildings, painted


def scene_objects(rgb, cover, woody, relief):
    roofs = cover[3]
    if roofs.any():
        # A roof finish can change class in mid-roof. Extend high-confidence regions
        # through nearby pixels at a comparable elevation, stopping at low courtyards.
        distance, nearest = distance_transform_edt(~roofs, return_indices=True)
        weights = gaussian_filter(roofs.astype(float), 5)
        local = gaussian_filter(np.where(roofs, relief, 0.), 5)/np.maximum(weights, 1e-8)
        minimum = max(1e-8, .08*np.percentile(relief, 98))
        elevated = relief > np.maximum(minimum, .58*local[tuple(nearest)])
        possible = (distance <= 21) & elevated & ~woody
        roofs = binary_propagation(roofs, mask=roofs | possible)
    buildings, ground_mask = building_outlines(roofs, relief)
    canopy = woody & ~ground_mask.astype(bool) & (relief > 0)
    # Split touching crowns at interior peaks; bound the spacing in broad stands.
    dist = distance_transform_edt(np.pad(canopy, 1))[1:-1, 1:-1]
    smooth = gaussian_filter(dist, 1.2)
    peaks, count = label((smooth == maximum_filter(smooth, size=13)) & (dist >= 2.5))
    seeds = np.zeros_like(peaks)
    for i, window in enumerate(find_objects(peaks), 1):
        local = np.where(peaks[window] == i, dist[window], -1.)
        y, x = np.unravel_index(np.argmax(local), local.shape)
        seeds[y+window[0].start, x+window[1].start] = i
    for y in range(12, canopy.shape[0], 22):
        for x in range(12, canopy.shape[1], 22):
            if dist[y,x] > 12 and not seeds[max(0,y-14):y+15, max(0,x-14):x+15].any():
                count += 1
                seeds[y,x] = count
    trees = []
    if count:
        nearest = distance_transform_edt(seeds == 0, return_distances=False, return_indices=True)
        regions = np.where(canopy, seeds[tuple(nearest)], 0)
        for i, window in enumerate(find_objects(regions), 1):
            if window is None:
                continue
            member = regions[window] == i
            yy, xx = np.nonzero(member)
            if len(xx) < 20:
                continue
            center = np.argwhere(seeds[window] == i)
            if not len(center):
                continue
            cy, cx = center[0]
            rx, ry = [float(np.clip(np.percentile(abs(v-c), 88)+1, 2, 32)) for v,c in ((xx,cx),(yy,cy))]
            top = float(np.percentile(relief[window][member], 90))
            rgb_color = np.percentile(rgb[window][member], 65, axis=0).round().astype(int)
            trees.append(dict(x=int(cx+window[1].start), y=int(cy+window[0].start),
                              rx=rx, ry=ry, height=top, color=rgb_color.tolist()))
            ground_mask[window][member] = 1
    return dict(buildings=buildings, trees=trees, side=relief.shape[0]), ground_mask
