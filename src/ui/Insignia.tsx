const paths = {
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  sound: "M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8m3-11q7 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m-6 0 6-6",
  music: "M9 17V6l12-3v11M9 17a3.5 2.6-20 1 1-7 2 3.5 2.6-20 1 1 7-2ZM21 14a3.5 2.6-20 1 1-7 2 3.5 2.6-20 1 1 7-2Z",
  turn: "m4 6 6 6-6 6m9-12 6 6-6 6",
  banner: "M5 22V3m0 1q4-3 8 0 4 2 7-1v10q-3 3-7 1-4-3-8 0",
  scroll: "M6 3h12q4 0 3 5h-4m0-2q0-3 2-3m-2 3v12q0 3-3 3H5q-3 0-3-5h10q0 5 3 5M5 16V6q0-3 3-3m0 5h6m-6 4h4",
  orders: "m4 20 4-4m-5-3 8 8M7 14 18 3h3v3L10 17m4-3 6 6m-7 1 8-8M10 7 6 3H3v3l4 4",
  shield: "m12 2 8 3v7q0 6-8 10-8-4-8-10V5Zm0 0v20",
  settings: "M3 6h12m4 0h2M3 12h3m4 0h11M3 18h10m4 0h4M15 4h4v4h-4zM6 10h4v4H6zM13 16h4v4h-4z",
  restart: "M4 4v6h6m-6 0a8 8 0 1 1 1 7",
  dice: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm2 4h.7m8.6 0h.7m-5.5 5h1m-5.5 5h.7m8.6 0h.7",
  save: "M4 3h12l5 5v13H3V3Zm3 0v6h9V3m-9 18v-8h10v8",
  load: "M3 18V4h7l3 3h7v4M3 20l4-9h15l-4 9Z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  upload: "M12 15V3M7 8l5-5 5 5M4 16v5h16v-5",
  close: "m5 5 14 14M19 5 5 19",
  target: "M12 3v3m0 12v3M3 12h3m12 0h3M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10Zm0 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z",
  sliders: "M4 7h10m4 0h2M4 17h4m4 0h8M14 5v4M8 15v4",
  keyboard: "M3 6h18q1 0 1 1v10q0 1-1 1H3q-1 0-1-1V7q0-1 1-1Zm3 4h1m3 0h1m3 0h1m3 0h1M6 14h12",
  codex: "M4 4h13a3 3 0 0 1 3 3v13H7a3 3 0 0 0-3 3V4Zm0 15a3 3 0 0 1 3-3h13M8 8h8M8 12h6",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function Crest() {
  return <svg className="crest" viewBox="0 0 54 64" fill="none" aria-hidden="true">
    <path d="M3 4Q27 10 51 4v36Q42 54 27 61 10 52 3 40Z" fill="#642c21" stroke="#c39459" strokeWidth="2" />
    <path d="M8 10Q27 14 46 10v28Q38 49 27 55 15 47 8 38Z" stroke="#b46844" />
    <path d="M15 20v7l3 3-2 11h22l-2-11 3-3v-7h-5v4h-4v-4h-6v4h-4v-4Z" fill="#f2d59e" />
    <path d="M24 41v-6q3-5 6 0v6M18 30h18" stroke="#642c21" fill="#642c21" />
    <path d="m27 8 3 6-3 4-3-4zm0 36 2 3-2 3-2-3z" fill="#ffe19c" />
  </svg>;
}
