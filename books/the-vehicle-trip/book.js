// Data for this book. Paths are relative to this folder.
// Choose-your-own-adventure (split and meet): "next" links pages, "choice" marks a page with two options.
// The pages are narrated by the videos' own English voice (Grok Imagine); there are no Mama/Papa recordings.
window.BOOK = {
  id: "the-vehicle-trip",
  title: "The Vehicle Trip",
  titleZh: "",
  videoSplit: 1008 / 1258,
  // Continuation pages ("hold": true) play once, hold their last frame, then continue to "next" by themselves.
  holdAndContinue: true,
  pages: [
    { id: "cover", hold: true, video: "video/cover.mp4", text: "Come along on a wonderful trip with the car, the train, the rocket, and the airplane!", image: "img/page00.webp", next: "01_station" },
    { id: "01_station", video: "video/01_station.mp4", text: "The car and the train are ready for a trip. \"Should we ride the car, or the train?\"", image: "img/page01.webp", choice: [{ label: "Car", emoji: "🚗", to: "02a_car", words: "cars?" }, { label: "Train", emoji: "🚆", to: "02b_train", words: "trains?" }] },
    { id: "02a_car", hold: true, video: "video/02a_car.mp4", text: "The car goes vroom, vroom down the sunny road.", image: "img/page02a.webp", next: "03_sky_field" },
    { id: "02b_train", hold: true, video: "video/02b_train.mp4", text: "The train goes choo-choo over the bridge.", image: "img/page02b.webp", next: "03_sky_field" },
    { id: "03_sky_field", video: "video/03_sky_field.mp4", text: "We made it to the big open field. The rocket and the airplane are waiting. \"Should we fly on the rocket, or the airplane?\"", image: "img/page03.webp", choice: [{ label: "Rocket", emoji: "🚀", to: "04a_rocket", words: "rockets?" }, { label: "Airplane", emoji: "✈️", to: "04b_plane", words: "airplanes?|aeroplanes?|planes?|air planes?|aero planes?" }] },
    { id: "04a_rocket", hold: true, video: "video/04a_rocket.mp4", text: "Whoosh! The rocket zooms up into the sky.", image: "img/page04a.webp", next: "05_landing" },
    { id: "04b_plane", hold: true, video: "video/04b_plane.mp4", text: "The airplane flies high over the soft clouds.", image: "img/page04b.webp", next: "05_landing" },
    { id: "05_landing", video: "video/05_landing.mp4", text: "Down we come, safe and sound. Look, the beach is on one side and the park is on the other. \"Should we go to the beach, or the park?\"", image: "img/page05.webp", choice: [{ label: "Beach", emoji: "🏖️", to: "06a_beach", words: "beach|beaches" }, { label: "Park", emoji: "🛝", to: "06b_park", words: "parks?" }] },
    { id: "06a_beach", hold: true, video: "video/06a_beach.mp4", text: "We play in the sand and watch the waves roll in.", image: "img/page06a.webp", next: "07_goodnight" },
    { id: "06b_park", hold: true, video: "video/06b_park.mp4", text: "We slide down the slide and run on the grass.", image: "img/page06b.webp", next: "07_goodnight" },
    { id: "07_goodnight", video: "video/07_goodnight.mp4", text: "The car, the train, the rocket, and the airplane all come home together. \"What a wonderful trip. Good night!\"", image: "img/page07.webp", end: true },
  ]
};
