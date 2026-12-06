// Site configuration. This is the only file you need to edit after deploying the Apps Script.
export const CONFIG = {
  // Google Apps Script web app URL (ends with /exec). See apps-script/README.md.
  endpoint: 'https://script.google.com/macros/s/AKfycbxBgF183acp-5ycCwcClwPoVG7nKe5e3MzdFNlM1yLpgd8vpI6VB8BoarMsqaHhZgl5aA/exec',

  // Where the "Գլխավոր էջ" button on the confirmation screen leads.
  // Leave empty to restart the questionnaire from screen 1.
  homeUrl: '',

  // Your phone numbers, shown as tap-to-call links when the visitor picks "Զանգ" on the contact screen.
  // Write them as they should appear, e.g. '+374 77 123456'. Leave the list empty to show nothing.
  phones: [],

  // Interface languages shown in the switcher, in this order. The first is the default.
  languages: ['hy', 'ru', 'en'],

  // localStorage key for saved answers. Change it to invalidate old saved progress.
  storageKey: 'design-questionnaire.v2'
};
