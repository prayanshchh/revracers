import "@fontsource-variable/saira/wdth.css";
import "./no-graphics.css";

const page = `
<main class="no-graphics" data-testid="no-graphics">
  <svg class="ng-logo" viewBox="0 0 122 30" role="img" aria-label="RevRacers"><use href="#brand-logo" /></svg>
  <h1>This browser can't use your graphics card</h1>
  <p>RevRacers needs it to draw the race. One of these usually fixes it:</p>
  <ol>
    <li>Open RevRacers in the latest desktop Chrome or Edge.</li>
    <li>In the browser's settings, search for <b>graphics acceleration</b>, turn it on and relaunch.</li>
    <li>Update your graphics driver, then restart the computer.</li>
  </ol>
  <button type="button">Try again</button>
</main>`;

export function showNoGraphics(): void {
  document.body.insertAdjacentHTML("beforeend", page);
  document.body.dataset["driveStatus"] = "error";
  document.title = "RevRacers · Graphics not available";
  document
    .querySelector(".no-graphics button")
    ?.addEventListener("click", () => {
      location.reload();
    });
}
