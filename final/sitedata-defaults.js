/* TSS Camp · default structural data (= original markup).
   Loaded both by the page (sitedata-render.js) and the admin panel
   ("Program & prices" tab). If Blobs is empty, this is applied and the site
   looks the way it did before the CMS was introduced. */
(function () {
  var INC = [
    "Accommodation at the Kapriz Issyk-Kul hotel: beachfront, private beach",
    "Three meals a day, plus a buffet",
    "Access to the gym and fitness center",
    "Hotel pool",
  ];
  window.TSS_SITEDATA_DEFAULTS = {
    prices: {
      breakdown: [
        { label: "Training package", sub: "8-day program", val: "$1500", soft: false },
        { label: "Accommodation, double room", sub: "per person", val: "$735", soft: false },
        { label: "Accommodation, single room", sub: "premium option", val: "$1470", soft: false },
        { label: "Flights", sub: "depends on your city, we'll help you book", val: "billed separately", soft: true },
        { label: "Add-on services", sub: "massage, video analysis, photoshoot and drone, yacht cruise", val: "optional", soft: true },
      ],
      totalLabel: "Total for the 8-day program",
      totalNote: "training package and accommodation in a double room",
      totalVal: "from $2,235",
    },
    tariffs: [
      { type: "Single room", price: "1470", cur: "$", note: "single occupancy", incLabel: "Included in the price", list: INC.slice() },
      { type: "Double room", price: "735", cur: "$", note: "per person", incLabel: "Included in the price", list: INC.slice() },
    ],
    days: [
      { date: "July 18, 2026 · arrival", title: "Day 1", sub: "First evening & introductions", desc: "Airport pickup and transfer to the venue. At the hotel you're welcomed with gifts and helped with check-in. In the evening, a group gathering: dinner, introductions and a tennis stand-up show with a guest comedian.", tags: ["Dinner", "Meet & greet", "Stand-up"], photo: "./assets/extra-3.png" },
      { date: "July 19 · tune-in", title: "Day 2", sub: "Personal assessment", desc: "Split session: we record your game on video, use AI to break down your technique, court movement and shot speed, and run accuracy tests. We determine your level and set goals for the week. Based on the results, we build a personal plan for the camp and match you with a group by level.", tags: ["AI video analysis", "1.5-hr split", "Personal plan"], photo: "./assets/day2.jpg" },
      { date: "July 20–21 · training", title: "Days 3–4", sub: "Deep dive into the game", desc: "Two group sessions: a morning (technical) and an evening (match-play) session of 1.5 hours each. We start the day with a 30-minute conditioning warm-up and end the evening with stretching to recover for the next day. In between, organized shared time, Social Time, to get to know each other better.", tags: ["2×1.5 hr", "Activation", "Social Time"], photo: "./assets/extra-4.png" },
      { date: "July 22 · rest day", title: "Day 5", sub: "Reset. A day off the court", desc: "A day off the court: an excursion (trekking or horseback riding) and tastings of Kyrgyz cuisine. Back at the hotel, massage, spa, the sea if you wish, followed by a group photoshoot on the court.", tags: ["Trekking", "Cuisine", "Photoshoot"], photo: "./assets/concept-c-hero.png" },
      { date: "July 23–24 · training", title: "Days 6–7", sub: "Peaking", desc: "The same rhythm: group sessions morning and evening, 1.5 hours each, conditioning warm-up in the morning and stretching in the evening. More focus on tactics and breaking down match situations on court. Social Time between sessions.", tags: ["2×1.5 hr", "Court", "Progress"], photo: "./assets/booking-balls.jpg" },
      { date: "July 25 · tournament", title: "Day 8", sub: "Your tournament & gala night", desc: "Final tournament, about 6 hours on court. Men's and women's singles and a mixed doubles category. Commemorative cups, medals and certificates, and in the evening a gala dinner with awards and a closing ceremony.", tags: ["Singles", "Mixed doubles", "Gala dinner"], photo: "./assets/day8.jpg" },
    ],
    hours: [
      { head: "Day 1 · July 18", sub: "Arrival", items: ["Airport pickup and transfer, gifts, check-in assistance", "<b>19:00</b> · group dinner", "<b>20:00</b> · gathering in the marquee: welcome, tennis stand-up with a comedian, introductions"] },
      { head: "Day 2 · July 19", sub: "Tune-in", items: ["<b>8:30</b> · group activation", "<b>9:00–12:00</b> · split sessions by level, 2 courts", "<b>15:00–18:00</b> · split sessions, 2 courts", "<b>18:00–19:00</b> · group stretching", "<b>19:30</b> dinner · <b>21:30</b> Social Time"] },
      { head: "Days 3–4 · July 20–21", sub: "Training", items: ["<b>8:30</b> activation · <b>9:00–12:00</b> tennis in two groups", "<b>12:00–14:00</b> lunch", "<b>15:00–18:00</b> match-play sessions and stretching", "<b>18:30</b> dinner · <b>21:30</b> Social Time"] },
      { head: "Day 5 · July 22", sub: "Off the court", items: ["<b>9:00</b> · excursion: trekking or horseback riding", "Tastings of Kyrgyz cuisine", "On return: massage, spa, the sea if you wish", "Group photoshoot on the court · group dinner in the evening"] },
      { head: "Days 6–7 · July 23–24", sub: "Training", items: ["The same rhythm as days 3–4: activation and tennis in the morning, match-play with stretching in the afternoon, more focus on tactics", "Lunch in the break, dinner and Social Time in the evening"] },
      { head: "Day 8 · July 25", sub: "Tournament · about 6 hr", items: ["Women's singles tournament in the morning", "Men's singles tournament in the afternoon", "Mixed doubles toward evening", "<b>21:30</b> · gala dinner with awards and closing ceremony"] },
    ],
  };
})();
