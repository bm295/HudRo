import { bootstrapApplication } from '@angular/platform-browser';
import localeVi from '@angular/common/locales/vi';
import { registerLocaleData } from '@angular/common';
import { appConfig } from './app/app.config';
import { App } from './app/app';

registerLocaleData(localeVi);

if ('serviceWorker' in navigator && location.port !== '4200') {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(console.error);
  });
}

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
