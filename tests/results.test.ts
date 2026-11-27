import { afterEach, describe, expect, it } from "vitest";
import { renderProcessingResult } from "../src/results";
import { validResultReport } from "./helpers/result-report";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("validated face-quality report rendering", () => {
  it("renders image dimensions, confidence, quality fields, versions and warnings", () => {
    const container = document.createElement("div");
    renderProcessingResult(container, validResultReport);

    expect(container.textContent).toContain("4000 × 3000 px original");
    expect(container.textContent).toContain("Faces detected");
    expect(container.textContent).toContain("91%");
    expect(container.textContent).toContain("sharp");
    expect(container.textContent).toContain("acceptable");
    expect(container.textContent).toContain("125.5");
    expect(container.textContent).toContain("face detection: yunet-2023mar-opencv-zoo-f12e1279");
    expect(container.textContent).toContain("1,245 ms");
  });

  it("renders warning content as text, never as executable markup", () => {
    const container = document.createElement("div");
    const report = {
      ...validResultReport,
      result: {
        ...validResultReport.result,
        images: {
          ...validResultReport.result.images,
          image_a: {
            ...validResultReport.result.images.image_a,
            quality_warnings: ["<img src=x onerror=alert(1)>"],
          },
        },
      },
    } as unknown as typeof validResultReport;
    renderProcessingResult(container, report);

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});
