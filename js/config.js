// Site configuration.
export const CONFIG = {
  // Contact buttons on the result page. Only links: nothing is sent from the site.
  contacts: {
    phone: '+37491590700',          // Զանգահարել (tel:)
    whatsapp: '37491590700',        // WhatsApp (https://wa.me/<number>, digits only)
    viber: '+37491590700',          // Viber (viber://chat?number=…)
    email: 'mabureau.studio@gmail.com' // Էլեկտրոնային փոստ (mailto:)
  },

  // Interface languages shown in the switcher, in this order. The first is the default.
  languages: ['hy', 'ru', 'en'],

  // localStorage key for unfinished answers, kept only on the visitor's device.
  storageKey: 'design-questionnaire.v2',

  // Saved answers are cleared this long after the last change (24 hours).
  storageMaxAgeMs: 24 * 60 * 60 * 1000,

  // Counts of reached steps (js/steps.js), only on this address; remove the block to switch counting off.
  counter: { host: 'ma-architects.pages.dev', url: 'https://ma-architects-count.ma-architects.workers.dev/c' }
};
