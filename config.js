// ===== Challenge settings =====
// GitHub usernames: only issues opened by these two accounts count.
// Letterboxd usernames: films are read from these public diaries every hour.
window.CHALLENGE = {
  repo: "JKP1008shine/movie-challenge",
  players: [
    { key: "sinjini", name: "Sinjini", github: "JKP1008shine", letterboxd: "_taeko" },
    { key: "sankalp", name: "Sankalp", github: "sankalpd000", letterboxd: "sankalpd000" }
  ],
  // WatchOut (watchout.html): the chill phase after the challenge. No points, just a shared target.
  // monthlyTarget = films the two of you aim to watch together each month. Change it any time.
  chill: { start: "2026-12-29", monthlyTarget: 20 }
};
