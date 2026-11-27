import type { ImageQualityResultItem, ProcessingResultReport } from "./api/types";

const WARNING_LABELS: Record<string, string> = {
  BLURRY_IMAGE: "This image may be blurry.",
  POSSIBLY_BLURRY_IMAGE: "Some blur may be present.",
  LOW_CONTRAST_IMAGE: "The image has low contrast.",
  LOW_RESOLUTION_IMAGE: "The image resolution is low for reliable detection.",
  NO_FACE_DETECTED: "No face was detected.",
  MULTIPLE_FACES_DETECTED: "More than one face was detected.",
  DETECTION_MAY_BE_UNRELIABLE: "Face detection may be unreliable for this image.",
  UNDEREXPOSED_IMAGE: "The image may be underexposed.",
  OVEREXPOSED_IMAGE: "The image may be overexposed.",
  COMPRESSION_BLOCK_ARTIFACTS_POSSIBLE: "Possible compression artifacts were detected.",
};

function labelWarning(code: string): string {
  return WARNING_LABELS[code] ?? code.toLowerCase().replaceAll("_", " ");
}

function metric(label: string, value: string): HTMLElement {
  const item = document.createElement("div");
  item.className = "result-metric";
  const name = document.createElement("span");
  name.className = "result-metric-label";
  name.textContent = label;
  const content = document.createElement("strong");
  content.className = "result-metric-value";
  content.textContent = value;
  item.append(name, content);
  return item;
}

function formatNumber(value: number, digits = 1): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value);
}

function renderImageResult(title: string, image: ImageQualityResultItem): HTMLElement {
  const section = document.createElement("section");
  section.className = "result-image-card";
  const heading = document.createElement("h4");
  heading.textContent = title;
  const summary = document.createElement("p");
  summary.className = "result-image-summary";
  summary.textContent = `${image.source_width} × ${image.source_height} px original · ${image.width} × ${image.height} px analyzed · ${image.image_format}`;

  const confidence = image.detections.length
    ? image.detections.map((detection, index) => `Face ${index + 1}: ${Math.round(detection.confidence * 100)}%`).join(" · ")
    : "No face confidence available";
  const metrics = document.createElement("div");
  metrics.className = "result-metrics-grid";
  metrics.append(
    metric("Faces detected", String(image.face_count)),
    metric("Detection confidence", confidence),
    metric("Blur assessment", image.quality.blur_assessment.replaceAll("_", " ")),
    metric("Exposure assessment", image.quality.exposure_assessment.replaceAll("_", " ")),
    metric("Sharpness score", formatNumber(image.quality.sharpness_score)),
    metric("Brightness / contrast", `${formatNumber(image.quality.mean_brightness)} / ${formatNumber(image.quality.contrast_score)}`),
    metric("Clipped shadows / highlights", `${formatNumber(image.quality.clipped_shadow_percent)}% / ${formatNumber(image.quality.clipped_highlight_percent)}%`),
    metric("Compression blockiness score", image.quality.compression_blockiness_score === null
      ? "Not assessed"
      : formatNumber(image.quality.compression_blockiness_score)),
    metric("Compression assessment", image.quality.compression_assessment.replaceAll("_", " ")),
  );

  const warningCodes = [...new Set([
    ...image.quality_warnings,
    ...image.detection_warnings,
    ...image.preprocessing_warnings,
  ])];
  const warnings = document.createElement("ul");
  warnings.className = "result-warning-list";
  warnings.setAttribute("role", "list");
  if (warningCodes.length === 0) {
    const none = document.createElement("li");
    none.textContent = "No specific image warnings were returned.";
    warnings.append(none);
  } else {
    for (const code of warningCodes) {
      const item = document.createElement("li");
      item.textContent = labelWarning(code);
      warnings.append(item);
    }
  }
  const warningHeading = document.createElement("h5");
  warningHeading.textContent = "Image quality and detection notes";
  section.append(heading, summary, metrics, warningHeading, warnings);
  return section;
}

export function renderProcessingResult(container: HTMLElement, report: ProcessingResultReport): void {
  container.replaceChildren();
  const metadata = document.createElement("dl");
  metadata.className = "result-metadata";
  const fields: Array<[string, string]> = [
    ["Operation", report.operation.name],
    ["Operation version", report.operation.version],
    ["Processing time", `${formatNumber(report.processing_time_ms, 0)} ms`],
    ["Result schema", report.schema_version],
  ];
  for (const [name, value] of fields) {
    const wrapper = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = name;
    description.textContent = value;
    wrapper.append(term, description);
    metadata.append(wrapper);
  }

  const versionsHeading = document.createElement("h4");
  versionsHeading.textContent = "Algorithms used";
  const versions = document.createElement("ul");
  versions.className = "algorithm-version-list";
  versions.setAttribute("role", "list");
  for (const [name, version] of Object.entries(report.algorithm_versions)) {
    const item = document.createElement("li");
    item.textContent = `${name.replaceAll("_", " ")}: ${version}`;
    versions.append(item);
  }

  const images = document.createElement("div");
  images.className = "result-images-grid";
  images.append(
    renderImageResult("Image A", report.result.images.image_a),
    renderImageResult("Image B", report.result.images.image_b),
  );
  const overallWarnings = [...new Set([...report.warnings, ...report.result.warnings])];
  const overallWarningSection = document.createElement("section");
  overallWarningSection.className = "overall-warnings";
  const overallWarningHeading = document.createElement("h4");
  overallWarningHeading.textContent = "Overall notes";
  const overallWarningList = document.createElement("ul");
  overallWarningList.className = "result-warning-list";
  overallWarningList.setAttribute("role", "list");
  if (overallWarnings.length === 0) {
    const none = document.createElement("li");
    none.textContent = "No overall analysis warnings were returned.";
    overallWarningList.append(none);
  } else {
    for (const code of overallWarnings) {
      const item = document.createElement("li");
      item.textContent = labelWarning(code);
      overallWarningList.append(item);
    }
  }
  overallWarningSection.append(overallWarningHeading, overallWarningList);
  container.append(metadata, versionsHeading, versions, overallWarningSection, images);
}
