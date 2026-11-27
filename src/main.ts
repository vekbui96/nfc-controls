/**
 * The standalone page (index.html).
 *   private build (:8445/nfc/): the editor, against the private API on the same origin.
 *   public build (Pages): a short note; tags open through Commons, not here.
 */
import { mount } from "./embed";

const root = document.getElementById("nfc-root");

if (root) {
  if (__NFC_TARGET__ === "private") {
    mount(root, {
      mode: "editor",
      source: "private",
      apiBase: new URL("../api/apps/nfc-controls/", document.baseURI).href,
      sessionUrl: new URL("../api/session", document.baseURI).href,
    });
  } else {
    root.className = "about";
    root.innerHTML =
      "<h1>NFC controls</h1>" +
      "<p>This is the part of Commons that runs NFC tags. Tags open on " +
      '<a href="https://vekbui96.github.io/commons/">Commons</a>, not here.</p>';
  }
}
