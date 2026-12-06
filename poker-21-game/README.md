# 🃏 포커 21 (Poker 21)

포커 카드 52장으로 즐기는 **21 만들기 게임**입니다. 안드로이드 앱(APK)으로 설치해
오프라인에서 플레이할 수 있고, J·Q·K 카드마다 붙은 **무늬별 특수 능력**이 승부를
뒤집습니다.

- 플랫폼: Android 7.0(API 24) 이상
- 화면: 전체 화면 WebView + HTML/CSS/JavaScript (인터넷 권한 없음, 화면은 APK 내부 assets)
- 빌드: Gradle 8.7 + AGP 8.3.2, JDK 17, compileSdk 34 — GitHub Actions 워크플로 정의 포함
- 최신 버전: **v1.0.1** (versionCode 2)

---

## ⬇️ APK 다운로드

| 방법 | 링크 |
| --- | --- |
| **릴리스(권장)** | [Releases · v1.0.1](https://github.com/dlsrks707-svg/C-Users-user-OneDrive-Project-list/releases/tag/v1.0.1) → `poker-21-game.apk` |
| 저장소 파일 | [`poker-21-game/apk/poker-21-game.apk`](./apk/poker-21-game.apk) |

- 버전: `1.0.1` (versionCode 2) · 크기 약 1.2MB · 디버그 서명(APK Signature Scheme v2)
- v1.0.0 이 이미 설치되어 있어도 **덮어쓰기 설치(업데이트)** 됩니다. (같은 서명 키 + versionCode 상향)

### 설치 방법 (안드로이드)

1. 위 링크에서 `poker-21-game.apk` 파일을 내려받습니다.
2. 파일을 열면 "출처를 알 수 없는 앱 설치" 안내가 나옵니다.
   → **설정 → 보안 → 출처를 알 수 없는 앱 설치** 에서 사용하는 브라우저(또는 파일 관리자)를 허용합니다.
3. 설치 후 홈 화면의 **포커 21** 아이콘으로 실행합니다.

> 디버그 서명(debug keystore)으로 빌드된 APK 입니다. 개인 사용·테스트용이며,
> Play 스토어 배포용으로는 릴리스 키로 다시 서명해야 합니다.

---

## 🐞 v1.0.1 수정 내역 (실행 직후 꺼지던 문제)

### 가장 중요했던 수정
1. **앱이 어떤 경우에도 말없이 죽지 않도록 방어**
   - `MainActivity.onCreate()` 의 모든 단계(테마 적용, 몰입 모드, WebView 생성, 페이지 로드)를
     개별 `try/catch` 로 감쌌습니다. 실패하면 앱이 종료되는 대신 **원인과 기기 정보를 보여주는
     안내 화면**(Android 버전 · 기기명 · WebView 버전 · 예외 메시지 + 다시 시도 버튼)이 나타납니다.
   - `WebView` 생성 자체가 실패하는 기기(WebView 미설치/손상/구버전)에서도 앱은 켜집니다.
2. **테마에서 minSdk 보다 높은 API 속성 제거**
   - `values/themes.xml` 에 있던 `android:windowLightNavigationBar`(API 27) 는 minSdk 24 기기에서
     알 수 없는 속성 id 가 되어 테마 적용이 실패할 수 있었습니다. (Android Lint `NewApi` 오류)
     해당 속성을 제거하고, 기기별 추가 설정은 코드에서 API 레벨을 확인해 처리합니다.
3. **페이지 로드 경로 이중화**
   - 기본: `androidx.webkit.WebViewAssetLoader` 로 `https://appassets.androidplatform.net/assets/index.html`
     (정식 https 출처 → `file://` 접근 제한·CORS 문제 없음, `localStorage` 전적 저장도 정상)
   - 실패 시: `file:///android_asset/index.html` 로 자동 재시도 (파일 접근 권한도 명시적으로 허용)
   - 그래도 실패하면 화면에 오류 코드와 함께 안내
4. **버전 코드 상향** — `versionCode 2` / `versionName 1.0.1` (기존 v1.0.0 위에 정상 업데이트 설치)

### 함께 고친 실행/플레이 버그
- **화면 회전·멀티윈도우**: `configChanges` 에 `smallestScreenSize` 등 추가 → 라운드 중 WebView 가
  재생성되어 판이 초기화되는 문제 방지
- **뒤로 가기**: 모달(규칙·능력·결과)이 열려 있으면 앱을 끄지 않고 **모달만 닫습니다**
  (`window.__poker21HandleBack`), 닫을 것이 없을 때만 종료
- **생명주기**: `onPause`/`onResume` 에서 WebView 일시정지·재개, `onDestroy` 에서 안전하게 해제
- **♠ 스페이드 취소**: 취소·배경 탭·뒤로 가기 어느 경로로 닫아도 뽑았던 2장이 덱으로 복귀
  (이전에는 배경 탭/뒤로 가기로 닫으면 덱에서 2장이 사라졌습니다)
- **타이머**: 모달이 열린 채로 타이머가 멈춘 경우 모달을 닫으면 남은 시간부터 다시 흐릅니다
- **라운드 정산 오류**: 정산 중 예외가 나도 게임이 잠기지 않고 새 라운드로 복구
- **game.js 로드 실패**: 화면에 원인 표시(이전에는 빈 화면)
- **시작 안전망**: 2.5초 안에 카드가 그려지지 않으면 오류 안내판 표시 → "검은 화면" 대신 이유를 알 수 있음
- **모바일 터치**: `touch-action: manipulation`, 두 번 탭 확대·길게 누르기 선택·탭 하이라이트 제거

### 확인한 정상 항목 (원인 아님)
- ES 모듈(`type="module"`) 미사용 → 클래식 스크립트만 사용 (CORS 차단 해당 없음)
- 런처 액티비티 `exported=true`, `MAIN`+`LAUNCHER`, 테마와 `android.app.Activity` 조합 정상
- 아이콘은 벡터 드로어블 1개로 모든 밀도에 대응(`aapt2 dump badging` 확인) — 별도 mipmap 불필요
- APK 안에 MainActivity·WebViewAssetLoader·Kotlin 표준 라이브러리 클래스 모두 포함 확인

### 검증 (기기 없이 실제 코드 경로 실행)
- `./gradlew testDebugUnitTest` — Robolectric 으로 **API 24 / API 34 에서 액티비티 생성→표시→일시정지→종료**
  생명주기를 실제 프레임워크 코드로 실행 (예외 없음)
- `node tests/rules.test.js` — 규칙 엔진 48개 검사 (에이스 여러 장, 잭팟 경계, 능력 불가 상황, 덱 소진, 3000라운드 랜덤)
- `node tests/ui.test.js` — jsdom 으로 실제 화면 9개 검사 (능력 4종, 스페이드 취소, 뒤로 가기, 자동 스탠드, 다음 라운드)

---

## 🎮 게임 규칙

### 목표
21을 넘지 않으면서 **최대한 21에 가까운 합계**를 만들면 이깁니다.
21을 넘으면 **버스트**로 즉시 패배합니다.

### 카드 값

| 카드 | 값 |
| --- | --- |
| 2 ~ 10 | 숫자 그대로 |
| J · Q · K | 10 |
| A | 1 또는 11 (11로 두면 21을 넘을 때 자동으로 1로 계산) |

### 잭팟과 승부 판정

| 상황 | 결과 |
| --- | --- |
| **두 장으로 21 (잭팟)** | 특수 승리 — 자동으로 이깁니다 |
| 21 대 21 | **카드 수가 적은 쪽** 승리 |
| 그 외 | 21 이하에서 합계가 높은 쪽 승리 |
| 합계도 카드 수도 같음 | 무승부 |

### 덱
플레이어와 딜러가 **각자 52장 개인 덱**(♥ ♦ ♣ ♠ × A, 2~10, J, Q, K)을 사용하고,
매 라운드 시작마다 새로 섞입니다.

### 턴 진행
- 라운드 시작: 플레이어는 덱에서 **1장**, 딜러는 **1장을 엎어서** 받습니다.
- **히트** : 카드 1장 추가 (합계가 21 이상이면 할 수 없음)
- **스탠드** : 턴을 마칩니다.
- 결정마다 **20초**가 주어지고, 시간이 지나면 **자동으로 스탠드**됩니다.
- 합계가 21이 되면 히트 버튼이 잠기고, 스탠드하면 승부를 봅니다.

### 딜러
플레이어 턴이 끝나면 엎어둔 카드를 공개하고, **합계가 17 미만인 동안** 계속 뽑습니다.
17 이상이 되면 A를 11로 세는 경우라도 멈춥니다. 딜러는 카드 능력을 쓰지 않습니다.

---

## ✨ 카드 능력 (J · Q · K 전용)

J·Q·K 카드는 무늬별 능력을 가지며, **카드마다 한 라운드에 1회** 사용할 수 있습니다.
내 턴에 손패의 J·Q·K 카드를 **탭**하면 능력창이 열립니다.

| 무늬 | 능력 | 예시 |
| --- | --- | --- |
| ♥ 하트 | 내 손패 **1장 제거** (능력을 쓴 카드 자신은 제외) | 손패가 5장일 때 한 장을 버려 카드 수를 줄임 |
| ♦ 다이아 | **양옆 카드의 값 2단계 내림** (A→2→…→K→A 순환) | 2 → K, 3 → A |
| ♣ 클로버 | **양옆 카드의 값 2단계 올림** (무늬 유지) | K → 2, A → 3 |
| ♠ 스페이드 | 덱에서 무작위 **2장 중 1장을 골라 교체**, 나머지는 덱으로 | 새 카드로 교체하며 다시 카드를 받는 효과 |

### 능력 세부 규칙
- 다이아·클로버는 **양옆 카드 모두**가 대상이며, 손패의 끝에 있는 카드는 옆에 있는
  한 장에만 적용됩니다. **옆 카드가 없으면 발동할 수 없습니다.**
- 능력으로 합계가 21을 넘으면 **버스트**로 라운드가 끝납니다. (능력 발동 전에
  값 변화를 미리 확인할 수 있습니다)
- 랭크가 바뀐 카드는 **바뀐 랭크를 기준으로** 능력 보유 여부가 정해집니다.
  (예: ♣ 로 10 → Q 가 되면 새 Q 의 능력을 쓸 수 있습니다)
- 제거·교체로 손에서 빠진 카드는 이번 라운드 동안 돌아오지 않고, 다음 라운드에
  새 덱으로 초기화됩니다.

---

## 🗂 프로젝트 구조

```
poker-21-game/
├── app/
│   ├── build.gradle                  # 앱 모듈 (compileSdk 34 / minSdk 24 / targetSdk 34)
│   └── src/
│       ├── main/
│       │   ├── AndroidManifest.xml   # 권한 없음, 세로 화면 고정
│       │   ├── java/com/dlsrks707/poker21/
│       │   │   └── MainActivity.kt   # 전체 화면 WebView + 몰입 모드 + 오류 안내 화면
│       │   ├── assets/               # 게임 본체 (오프라인 실행)
│       │   │   ├── index.html        # 화면 구조 + 시작 실패 안내판
│       │   │   ├── style.css         # 다크 펠트 테이블 테마, 반응형
│       │   │   ├── game.js           # 게임 규칙 엔진 (DOM 비의존)
│       │   │   └── app.js            # 렌더링 · 20초 타이머 · 능력 모달 · 결과
│       │   └── res/                  # 아이콘, 테마, 문자열
│       └── test/java/com/dlsrks707/poker21/
│           └── MainActivityLaunchTest.kt   # Robolectric 액티비티 실행 테스트
├── apk/
│   └── poker-21-game.apk             # assembleDebug 로 빌드한 설치 파일
├── tests/
│   ├── rules.test.js                 # 규칙 엔진 테스트 (node)
│   └── ui.test.js                    # 화면 테스트 (jsdom)
├── gradle/wrapper/                   # Gradle 8.7 래퍼
├── build.gradle                      # 루트 (AGP 8.3.2, Kotlin 1.9.23)
├── ci/
│   └── build-apk.yml                 # GitHub Actions 워크플로 정의
├── settings.gradle
└── README.md
```

루트의 워크플로 정의 사본([`poker-21-game/ci/build-apk.yml`](./ci/build-apk.yml))이
`poker-21-game/` 디렉터리에서 Gradle 빌드를 실행하고 APK 를 산출물로 올립니다.
(`.github/workflows/build-apk.yml` 로 등록하면 자동 빌드가 시작됩니다)

---

## 🔧 직접 빌드하기

```bash
# JDK 17 과 Android SDK(compileSdk 34, build-tools) 가 필요합니다
cd poker-21-game
./gradlew assembleDebug
# 결과물: app/build/outputs/apk/debug/app-debug.apk
```

Android Studio 에서는 `poker-21-game` 폴더를 프로젝트로 열고 **Run** 하면 됩니다.

### 테스트

```bash
# 1) 액티비티가 예외 없이 뜨는지 (Robolectric, 기기/에뮬레이터 불필요)
./gradlew testDebugUnitTest

# 2) 게임 규칙 엔진 (node)
node tests/rules.test.js

# 3) 실제 화면 동작 (jsdom 필요: npm install jsdom)
node tests/ui.test.js
```

### GitHub Actions
- 정의 파일: [`ci/build-apk.yml`](./ci/build-apk.yml)
- 트리거: `main` 브랜치에 `poker-21-game/**` 변경이 push 될 때(또는 수동 실행)
- 단계: checkout → JDK 17(temurin) → Gradle 8.7 → `assembleDebug` → APK artifact 업로드
- 산출물 이름: `poker-21-game-apk`

> 저장소 자동화 권한에 **워크플로 쓰기(Workflows) 권한이 없어** `.github/workflows/` 에는
> 올라가지 않았습니다. 자동 빌드를 쓰려면 GitHub 웹에서 `ci/build-apk.yml` 내용을
> `.github/workflows/build-apk.yml` 로 복사해 커밋하거나, 저장소 권한에 Workflows 를
> 추가하면 됩니다. 그 전까지 `apk/poker-21-game.apk` 는 위와 동일한 조건
> (JDK 17 · Android SDK 34 · Gradle 8.7)으로 로컬 `assembleDebug` 빌드한 파일입니다.

---

## 📝 개발 노트

- 게임 규칙은 `assets/game.js` 에 **순수 함수/클래스**로 분리되어 있어 브라우저 없이도
  검증할 수 있습니다. (`assets/app.js` 는 화면과 타이머만 담당)
- 화면은 `WebViewAssetLoader`(https 출처)로 열고, 실패하면 `file:///android_asset/` 으로
  자동 재시도합니다. 두 경로 모두 APK 내부 파일만 읽습니다. (네트워크 사용 없음)
- 20초 타이머는 `requestAnimationFrame` 기반이며, 능력 선택 창이 열리면 멈췄다가
  닫히면 남은 시간부터 다시 흐릅니다.
- 전적(승·패·무)은 기기의 `localStorage` 에 저장되고, 앱을 삭제하면 함께 사라집니다.
- 외부 네트워크를 쓰지 않습니다. 인터넷 권한이 없는 APK 입니다.
- 앱이 실행되지 않는 상황을 대비해 **오류 안내 화면**(네이티브 + HTML 두 겹)을 두었습니다.
  문제가 생기면 검은 화면 대신 원인과 기기 정보가 표시되며, 그것을 캡처해 알려주시면
  원인 파악이 빠릅니다.

## 라이선스
개인 프로젝트입니다. 카드 게임 규칙과 코드는 자유롭게 참고할 수 있습니다.
