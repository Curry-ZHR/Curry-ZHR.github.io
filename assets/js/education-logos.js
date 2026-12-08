(function () {
  "use strict";

  function foregroundBox(context, width, height) {
    const { data } = context.getImageData(0, 0, width, height);
    const corners = [0, width - 1, width * (height - 1), width * height - 1];
    const transparent = corners.every(pixel => data[pixel * 4 + 3] < 26);
    const light = corners.every(pixel => data.subarray(pixel * 4, pixel * 4 + 3).every(value => value > 235));
    if (!transparent && !light) return { left: 0, top: 0, right: width, bottom: height };

    const columns = Array.from({ length: width }, () => ({ top: height, bottom: 0 }));
    const box = { left: width, top: height, right: 0, bottom: 0 };
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        if (data[offset + 3] < 26) continue;
        if (!transparent && Math.min(data[offset], data[offset + 1], data[offset + 2]) > 232) continue;
        const column = columns[x];
        column.top = Math.min(column.top, y);
        column.bottom = y + 1;
        box.left = Math.min(box.left, x);
        box.top = Math.min(box.top, y);
        box.right = Math.max(box.right, x + 1);
        box.bottom = y + 1;
      }
    }

    const contentHeight = box.bottom - box.top;
    if (contentHeight <= 0) return { left: 0, top: 0, right: width, bottom: height };
    if (box.right - box.left < contentHeight * 2.7) return box;

    // A horizontal school signature can put a full-height emblem before its name.
    // Use the emblem when a clear vertical gap separates it from the wordmark.
    let emblemTop = height;
    let emblemBottom = 0;
    let emblemRight = box.left;
    const gap = Math.ceil(contentHeight * 0.12);
    for (let x = box.left; x < box.left + contentHeight * 1.6; x++) {
      const column = columns[x];
      if (column.bottom) {
        emblemTop = Math.min(emblemTop, column.top);
        emblemBottom = Math.max(emblemBottom, column.bottom);
        emblemRight = x + 1;
      }
      if (x + 1 - emblemRight >= gap && emblemRight - box.left >= contentHeight * 0.45 &&
          emblemBottom - emblemTop >= contentHeight * 0.8) {
        return { left: box.left, top: emblemTop, right: emblemRight, bottom: emblemBottom };
      }
    }
    return box;
  }

  function sizeLogo(image) {
    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || new URL(image.currentSrc).origin !== location.origin) return;

    const scale = Math.min(1, 512 / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let box;
    try {
      box = foregroundBox(context, canvas.width, canvas.height);
    } catch {
      return;
    }

    const sourceScaleX = naturalWidth / canvas.width;
    const sourceScaleY = naturalHeight / canvas.height;
    const width = (box.right - box.left) * sourceScaleX;
    const height = (box.bottom - box.top) * sourceScaleY;
    const inset = 6;
    const size = 112;
    const fit = (size - 2 * inset) / Math.max(width, height);
    const displayWidth = width * fit;
    const displayHeight = height * fit;
    canvas.width = size;
    canvas.height = size;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, box.left * sourceScaleX, box.top * sourceScaleY, width, height,
      (size - displayWidth) / 2, (size - displayHeight) / 2, displayWidth, displayHeight);
    image.src = canvas.toDataURL("image/png");
  }

  for (const image of document.querySelectorAll(".education-logo img")) {
    if (image.complete) sizeLogo(image);
    else image.addEventListener("load", () => sizeLogo(image), { once: true });
  }
})();
