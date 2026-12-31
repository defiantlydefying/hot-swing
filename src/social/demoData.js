// Fictional demo players and activity, used until accounts exist. Every
// name, team and number here is made up. The captions, recaps and duel
// commentary written here are shown only until Gemini's version loads, or
// when AI is unavailable.

export const DEMO_TEAM = {
  id: 'riverside',
  name: 'Riverside Racquets',
  challenge: { title: 'Team 60', text: 'Log 60 swings as a team this week', progress: 41, goal: 60, endsIn: '3 days' },
}

export const ME = 'you'

export const PLAYERS = [
  { id: 'you', name: 'You', initials: 'ME', hue: 262, elo: 1184, streak: 3, wins: 7, losses: 5, onCourt: null, bestScore: 77, topSpeed: 61, badges: ['first-serve', 'heat-check', 'streak-3'] },
  { id: 'maya', name: 'Maya Chen', initials: 'MC', hue: 285, elo: 1412, streak: 6, wins: 19, losses: 6, onCourt: 12, bestScore: 88, topSpeed: 63, badges: ['first-serve', 'giant-killer', 'streak-5', 'hot-swing'] },
  { id: 'jordan', name: 'Jordan Reyes', initials: 'JR', hue: 200, elo: 1296, streak: 4, wins: 14, losses: 9, onCourt: 4, bestScore: 81, topSpeed: 68, badges: ['first-serve', 'heat-check'] },
  { id: 'priya', name: 'Priya Patel', initials: 'PP', hue: 320, elo: 1241, streak: 5, wins: 11, losses: 8, onCourt: null, bestScore: 79, topSpeed: 55, badges: ['first-serve', 'leg-day', 'streak-5'] },
  { id: 'theo', name: 'Theo Okafor', initials: 'TO', hue: 160, elo: 1158, streak: 0, wins: 6, losses: 7, onCourt: null, bestScore: 72, topSpeed: 58, badges: ['first-serve'] },
  { id: 'sam', name: 'Sam Rivera', initials: 'SR', hue: 40, elo: 1105, streak: 2, wins: 5, losses: 6, onCourt: 31, bestScore: 70, topSpeed: 50, badges: ['first-serve'] },
  { id: 'lena', name: 'Lena Novak', initials: 'LN', hue: 230, elo: 1063, streak: 1, wins: 3, losses: 5, onCourt: null, bestScore: 66, topSpeed: 47, badges: ['first-serve'] },
  { id: 'kai', name: 'Kai Tanaka', initials: 'KT', hue: 180, elo: 987, streak: 0, wins: 2, losses: 6, onCourt: null, bestScore: 61, topSpeed: 54, badges: [] },
]

export const BADGES = {
  'first-serve': { name: 'First Serve', text: 'Analyzed a first swing', icon: 'tennis' },
  'heat-check': { name: 'Heat Check', text: 'Racket speed over 65 mph', icon: 'flame' },
  'leg-day': { name: 'Leg Day', text: 'Leg drive over 400°/s', icon: 'leg-drive' },
  'giant-killer': { name: 'Giant Killer', text: 'Beat someone 150+ ELO higher', icon: 'duel' },
  'streak-3': { name: '3-Week Streak', text: 'Hit 3 weeks in a row', icon: 'bolt' },
  'streak-5': { name: '5-Week Streak', text: 'Hit 5 weeks in a row', icon: 'streak' },
  'hot-swing': { name: 'Hot Swing of the Day', text: 'Top swing of the day', icon: 'ranks' },
}

export const HOT_SWING = {
  playerId: 'maya',
  score: 88,
  pose: 'finish',
  stats: { speed: 63, speedKind: 'racket', path: 22, turn: 742 },
  caption: 'Maya whipped her shoulders around at 742°/s and drove up through the ball, hand rising 22° through contact. Textbook heat.',
}

export const POSTS = [
  {
    id: 'p1', type: 'swing', playerId: 'jordan', ago: '18m', score: 81, pose: 'contact',
    stats: { speed: 68, speedKind: 'racket', path: 15, turn: 701 }, swings: 9, kudos: 6,
    comments: [
      { id: 'c1', playerId: 'maya', ago: '12m', text: 'ok that racket speed is unreal' },
      { id: 'c2', playerId: 'sam', ago: '5m', text: 'teach me your ways' },
    ],
    caption: 'new top speed?? 👀',
  },
  { id: 'p2', type: 'duel', duelId: 'd4', ago: '1h' },
  {
    id: 'p3', type: 'recap', ago: '3h', week: 'Week 51',
    stats: { week: 51, swings: 41, lastWeek: 29, fastest: { playerId: 'jordan', mph: 68 }, streak: { playerId: 'priya', weeks: 5 }, turnAvg: 640, lastTurnAvg: 612 },
    text: 'Riverside logged 41 swings this week, up 12 from last week. Jordan cracked 68 mph of racket speed, the team\'s fastest yet, and Priya kept her streak alive for a fifth straight week. Average body turn climbed from 612°/s to 640°/s.',
  },
  {
    id: 'p4', type: 'swing', playerId: 'priya', ago: '5h', score: 79, pose: 'loadup',
    stats: { speed: 52, speedKind: 'racket', path: 19, turn: 655 }, swings: 14, kudos: 9,
    comments: [
      { id: 'c3', playerId: 'jordan', ago: '4h', text: 'the leg drive is so much better than last week' },
      { id: 'c4', playerId: 'maya', ago: '4h', text: 'that loadup 🔥' },
      { id: 'c5', playerId: 'theo', ago: '3h', text: 'how are you getting that low' },
      { id: 'c6', playerId: 'priya', ago: '3h', text: 'squats. so many squats', replyTo: 'c5' },
    ],
    caption: 'legs finally doing some work',
  },
  { id: 'p5', type: 'nudge', playerId: 'theo', ago: '' },
  {
    id: 'p6', type: 'swing', playerId: 'sam', ago: '1d', score: 70, pose: 'finish',
    stats: { speed: 49, speedKind: 'racket', path: 24, turn: 512 }, swings: 6, kudos: 3,
    comments: [],
    caption: '',
  },
  {
    id: 'p7', type: 'swing', playerId: 'maya', ago: '2d', score: 84, pose: 'contact',
    stats: { speed: 60, speedKind: 'racket', path: 20, turn: 728 }, swings: 11, kudos: 12,
    comments: [
      { id: 'c7', playerId: 'kai', ago: '2d', text: 'contact is so far out front, love it' },
      { id: 'c8', playerId: 'jordan', ago: '2d', text: 'rematch soon 👀' },
      { id: 'c9', playerId: 'maya', ago: '2d', text: 'anytime', replyTo: 'c8' },
      { id: 'c10', playerId: 'lena', ago: '1d', text: 'what drill is this from?' },
      { id: 'c11', playerId: 'maya', ago: '1d', text: 'shadow swings with a towel, 3x20 before practice', replyTo: 'c10' },
    ],
    caption: 'contact way out front today'
  },
]

// Post comments: replyTo is the id of the comment being answered. Replies
// show one level deep, in the thread of the top comment they lead back to.

// status: 'yours' (you need to answer), 'theirs' (waiting on them), 'done'.
// task: the strokes each side has to hit, in order (see duels.js). theirs:
// the rival's entry, already in, for duels waiting on you. The two waiting on
// you ask for forehands, so the demo can answer them with a forehand clip.
export const DUELS = [
  {
    id: 'd1', challenger: 'maya', opponent: 'you', mode: 'style', status: 'yours', ago: '2h', note: 'rematch?',
    task: ['forehand', 'forehand', 'forehand'],
    theirs: { score: 81, speed: 60, speedKind: 'racket', handSpeed: 41, turn: 720, legs: 380, path: 24 },
  },
  {
    id: 'd6', challenger: 'sam', opponent: 'you', mode: 'speed', status: 'yours', ago: '20m',
    task: ['forehand', 'forehand', 'forehand'],
    theirs: { score: 70, speed: 52, speedKind: 'racket', handSpeed: 36, turn: 610, legs: 300, path: 19 },
  },
  { id: 'd2', challenger: 'you', opponent: 'jordan', mode: 'speed', status: 'theirs', ago: '5h', task: ['forehand', 'backhand', 'slice'] },
  {
    id: 'd3', challenger: 'you', opponent: 'theo', mode: 'style', status: 'done', ago: 'yesterday',
    a: { score: 77, speed: 61, turn: 690, legs: 352, path: 21 },
    b: { score: 72, speed: 56, turn: 610, legs: 288, path: 17 },
    elo: { a: 15, b: -15 },
    commentary: 'Close one. You turned 80°/s faster and pushed up harder off your legs. Theo kept it tight with a clean path; a bit more leg drive would have flipped it.',
  },
  {
    id: 'd4', challenger: 'priya', opponent: 'jordan', mode: 'style', status: 'done', ago: '1h',
    a: { score: 79, speed: 52, turn: 655, legs: 410, path: 24 },
    b: { score: 74, speed: 68, turn: 701, legs: 260, path: 12 },
    elo: { a: 18, b: -18 },
    commentary: 'Jordan brought the heat with 68 mph of racket speed and the faster turn, but style is not speed. Priya drove up off her legs at 410°/s and swung low to high at 24°, while Jordan\'s path stayed flat. Upset, by the ratings.',
  },
  {
    id: 'd5', challenger: 'maya', opponent: 'you', mode: 'style', status: 'done', ago: '3 days ago',
    a: { score: 86, speed: 60, turn: 735, legs: 398, path: 26 },
    b: { score: 71, speed: 61, turn: 590, legs: 270, path: 18 },
    elo: { a: 9, b: -9 },
    commentary: 'You matched Maya on racket speed, 61 mph to 60, but she turned 145°/s faster and got a lot more out of her legs. A clean sweep of the technique rows. Hence the rematch request.',
  },
]

export const DUEL_MODES = {
  style: { name: 'Style duel', text: 'Higher style score wins' },
  speed: { name: 'Speed duel', text: 'Faster racket speed wins (hand speed if a clip lost the racket)' },
}
