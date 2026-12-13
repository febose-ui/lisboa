import { el, uiButton } from "../dom";

/** Modal sheet that hosts the map settings or the data credits. */
export function buildSheet() {
  const sheetOverlay = el("div", "lisboa-modal lisboa-modal-top");
  sheetOverlay.hidden = true;
  const sheetDialog = el("section", "lisboa-dialog lisboa-sheet");
  sheetDialog.tabIndex = -1;
  sheetDialog.setAttribute("role", "dialog");
  sheetDialog.setAttribute("aria-modal", "true");
  sheetDialog.setAttribute("aria-labelledby", "lisboa-sheet-title");
  const sheetHeader = el("header", "lisboa-sheet-head");
  const sheetTitle = el("h2", undefined, "");
  sheetTitle.id = "lisboa-sheet-title";
  const closeSheetButton = uiButton("×", "close-sheet", "lisboa-phone-close");
  closeSheetButton.dataset.i18nAria = "close";
  sheetHeader.append(sheetTitle, closeSheetButton);
  const sheetBody = el("div", "lisboa-sheet-body");
  sheetDialog.append(sheetHeader, sheetBody);
  sheetOverlay.append(sheetDialog);
  return { sheetOverlay, sheetDialog, sheetTitle, sheetBody };
}
