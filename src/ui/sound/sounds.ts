/**
 * 게임의 모든 소리 파일. 파일을 바꾸면 소리가 바뀐다. 코드는 고치지 않는다.
 * 파일이 없거나 읽지 못하면 그 소리만 나지 않는다.
 * 지금 파일은 scripts/make-audio.mjs가 만든다.
 */
export const effectFiles = {
  start: 'assets/audio/start.mp3',
  page: 'assets/audio/page.mp3',
  stage: 'assets/audio/stage.mp3',
  evidence: 'assets/audio/evidence.mp3',
  card: 'assets/audio/card.mp3',
  question: 'assets/audio/question.mp3',
  success: 'assets/audio/success.mp3',
  miss: 'assets/audio/miss.mp3',
  seal: 'assets/audio/seal.mp3',
  hint: 'assets/audio/hint.mp3',
  accuse: 'assets/audio/accuse.mp3',
  endingSolved: 'assets/audio/ending-solved.mp3',
  endingFailed: 'assets/audio/ending-failed.mp3',
};

export type Effect = keyof typeof effectFiles;

export const music = {
  file: 'assets/audio/music.mp3',
  /**
   * 파일 안에서 되풀이하는 구간(초). 앞뒤의 남는 부분은 mp3를 푸는 방식의 차이를 받아 준다.
   * 길이가 length와 다른 파일로 바꾸면 이 구간을 쓰지 않고 파일 전체를 되풀이한다.
   */
  loop: { length: 64.5, start: 0.125, end: 64.125 },
};

/** 파일의 크기에 곱하는 값 */
export const volume = { effects: 0.8, music: 0.35 };
