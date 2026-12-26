// src/background.js - Service worker: the toolbar button opens the side panel, and scheduled tasks run here at their
// time (src/lib/scheduler.js), even with the panel closed. Everything else runs in the panel.
import { armAll, runTask, taskOfAlarm } from "./lib/scheduler.js";

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  armAll();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  armAll();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  const id = taskOfAlarm(alarm.name);
  if (id) runTask(id).catch((err) => console.warn("tarefa programada falhou", err));
});
