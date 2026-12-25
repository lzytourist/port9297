/** Where the Light/Dark choice is kept in localStorage. */
export const THEME_KEY = "cloudlab.theme";

/**
 * Runs before the page is painted (see app/layout.tsx): turns dark mode on from the saved
 * choice, so a reload doesn't show the light theme first. It sets the same class as
 * Cloudscape's applyMode, on the body, where Cloudscape's dark styles look for it.
 */
export const THEME_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(THEME_KEY)})==="dark"){document.body.classList.add("awsui-dark-mode");document.documentElement.style.colorScheme="dark"}}catch(e){}`;
