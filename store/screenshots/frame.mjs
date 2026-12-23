// Frames the raw app captures in source/<lang>/ (430×932 pt at 3×, from the web build) into store screenshots
// with a caption. Run from this folder: node frame.mjs (needs Playwright; Chromium path via CHROMIUM).
// Order here is the order in the stores: the first three are the ones people see without scrolling.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const SHOTS = {
  ru: [
    ['today', 'Одно дело в день', 'для вас двоих'],
    ['today-question', 'Ответ партнёра', 'откроется после вашего'],
    ['pet', 'Питомец бережёт', 'вашу серию'],
    ['memories', 'Вся ваша история', 'в одном месте'],
    ['calendar', 'Общий календарь', 'видно, кто свободен'],
    ['shopping', 'Список покупок', 'и дела по дому'],
    ['goal', 'Общие цели', 'шаг за шагом'],
    ['chess', 'Шахматы вдвоём', 'ходите, когда удобно'],
  ],
  kk: [
    ['today', 'Күніне бір іс', 'екеуіңізге'],
    ['today-question', 'Серіктестің жауабы', 'сіздікінен кейін ашылады'],
    ['pet', 'Кішкентай досыңыз', 'серияңызды сақтайды'],
    ['memories', 'Бар тарихыңыз', 'бір жерде'],
    ['calendar', 'Ортақ күнтізбе', 'кім бос екені көрінеді'],
    ['shopping', 'Сатып алу тізімі', 'және үй шаруасы'],
    ['goal', 'Ортақ мақсаттар', 'қадам сайын'],
    ['chess', 'Екеуара шахмат', 'ыңғайлы кезде жүріңіз'],
  ],
};
// App Store 6.9" (required) and 6.1" slots, Google Play phone (Play allows at most a 2:1 aspect ratio).
const SIZES = { ios: [1320, 2868], 'ios-6.1': [1179, 2556], android: [1080, 1920] };

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
for (const [lang, shots] of Object.entries(SHOTS)) {
  for (const [platform, [w, h]] of Object.entries(SIZES)) {
    const dir = `${lang}/${platform}`;
    mkdirSync(dir, { recursive: true });
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    for (const [i, [name, line1, line2]] of shots.entries()) {
      const src = `data:image/jpeg;base64,${readFileSync(`source/${lang}/${name}.jpg`).toString('base64')}`;
      const shotH = Math.round(h * 0.74);
      await page.setContent(`
        <body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;background:radial-gradient(circle at 50% 0%,#6b3a6e,#2a1630 45%,#170F1D 80%);
          font-family:-apple-system,'Inter','Segoe UI',sans-serif;color:#F5EDE3;display:flex;flex-direction:column;align-items:center">
          <div style="margin-top:${h * 0.06}px;padding:0 ${w * 0.05}px;text-align:center;font-size:${w * 0.072}px;font-weight:700;line-height:1.15">
            ${line1}<br><span style="color:#F2A7C7;font-size:${w * 0.062}px">${line2}</span>
          </div>
          <img src="${src}" style="margin-top:auto;height:${shotH}px;border-radius:${w * 0.06}px ${w * 0.06}px 0 0;
            border:${Math.round(w * 0.008)}px solid #4a3350;border-bottom:none;box-shadow:0 0 ${w * 0.05}px rgba(242,167,199,.18)">
        </body>`);
      await page.screenshot({ path: `${dir}/${i + 1}-${name}.jpg`, type: 'jpeg', quality: 90 });
    }
    await page.close();
  }
}
await browser.close();
