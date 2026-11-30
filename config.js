// Settings of the study. Edit this file only.
window.STUDY_CONFIG = {
  // Web app URL of the Google Apps Script that stores the answers
  // (see backend/SETUP.md). While this is empty the page runs in preview
  // mode and nothing is saved.
  endpoint: "https://script.google.com/macros/s/AKfycbwG3dUlAvDiPAZkLydBR1MCZeiLXotPJJyKSI-dVmU2vyUitr7OJNMREEydj5Jf8jkekQ/exec",

  // Completion code of the study in Prolific ("Redirect participants" option).
  // The page sends the participant to
  // https://app.prolific.com/submissions/complete?cc=<code> at the end.
  completionCode: "CSE9VXOJ",

  // Shown on the welcome screen.
  estimatedMinutes: 90,

  // The Next button of a task unlocks after this many seconds.
  minSecondsPerTask: 8,

  // Extra consent text, for example an ethics approval number or a contact
  // address. Plain text. Leave empty for none.
  consentExtra: "",
};
