# 자정의 건배

사건 파일형 추리 웹 게임. 증거 보드, 심문 기록, 최종 추리 세 화면으로 7단계를 진행한다. 서버 없이 빌드 결과물만으로 플레이한다.

사건 데이터 `data/case-002.json`에는 결말이 들어 있다. 직접 풀어 볼 사람은 열지 않는다.

인물 초상 그림은 들어 있지 않다. 그 자리에는 임시 대체물이 나온다. 사건 데이터에 적힌 경로(`assets/portraits/`)에 그림 파일을 넣으면 그 그림이 나온다.

## 실행

설치는 pnpm으로 한다. 버전은 `pnpm-lock.yaml`을 따른다.

```bash
pnpm install     # 처음 한 번만 한다
pnpm dev         # 개발 서버를 띄운다. 터미널에 나온 주소를 연다
pnpm build       # 타입을 검사하고 빌드한다. 결과물은 dist/ 폴더에 생긴다
pnpm preview     # 빌드 결과물을 로컬에서 미리 본다
```

정적 배포에는 `dist/` 폴더 전체를 올린다. 서버와 로그인은 필요 없다.
타입 오류가 있으면 `pnpm build`가 실패한다.

## 사건 데이터 넣기

사건은 `data/` 아래 JSON 파일 하나다. 형식은 `data/schema.ts`에 정의되어 있다.

엔진이 읽는 사건은 `src/case/index.ts`의 import 한 줄로 정한다.

```ts
import data from '../../data/case-002.json' with { type: 'json' };
```

파일을 바꾸려면 이 경로만 고친다.
`data/case-dev.json`은 화면과 규칙을 확인하는 더미 데이터다. 실제 사건이 아니다.

사건을 바꾼 뒤에는 검사한다.

```bash
pnpm validate                      # 엔진이 읽는 사건을 검사한다
pnpm validate data/파일이름.json   # 지정한 파일을 검사한다
```

검사는 형식과 내용을 본다. 형식은 `data/schema.ts`의 타입이다. 내용은 id 참조, 플래그, 도달 가능 여부다.
`통과`가 나오면 통과다. `실패`가 나오면 줄 번호를 따라 고친다. `주의`는 경고이고 실패가 아니다.

이미지는 JSON의 `image` 경로에 맞춰 `assets/` 아래에 파일만 넣는다. 예: `assets/evidence/mask.jpg`.
파일이 없으면 종류별 임시 대체물이 나온다. 파일을 넣으면 그 그림이 나온다. 코드는 고치지 않는다.
빌드 결과물에는 `assets/concepts/`와 `sheet.webp`가 들어가지 않는다.

## 검사

단위 테스트는 vitest로 돌린다.

```bash
pnpm test
```

자동 플레이 검사는 새 게임부터 최종 지목까지 버튼을 눌러 본다.
이 스크립트는 서버를 띄우지 않는다. 설치된 Chrome을 쓴다. 개발 서버를 먼저 띄운다.

```bash
pnpm dev -- --port 4317
BASE_URL=http://localhost:4317 node scripts/playthrough.mjs
```

`BASE_URL`을 생략하면 `http://localhost:4317`을 쓴다. 다른 포트면 `BASE_URL`로 지정한다.
`--selftest`를 붙이면 누설 검사가 일부러 넣은 누설을 잡는지만 본다.
`OUT_DIR` 환경 변수로 결과를 저장할 폴더를 바꾼다.

키보드 플레이 검사는 Tab, Enter, 화살표, Esc 같은 키만으로 새 게임부터 결말까지 간다.
이 스크립트도 서버를 띄우지 않고 설치된 Chrome을 쓴다.

```bash
pnpm dev -- --port 4317
BASE_URL=http://localhost:4317 node scripts/keyboard.mjs
```

소리 파일은 스크립트로 만들고 잰다. ffmpeg가 있어야 한다. 파일 경로는 `src/ui/sound/sounds.ts`에 모여 있다.

```bash
node scripts/make-audio.mjs           # assets/audio/의 파일을 모두 다시 만들고 잰다
node scripts/make-audio.mjs --check   # 지금 있는 파일을 재기만 한다
```

소리 재생 검사는 브라우저에서 소리가 실제로 나는지 본다. 서버는 띄우지 않고 설치된 Chrome을 쓴다.

```bash
BASE_URL=http://localhost:4317 node scripts/sound.mjs
```
