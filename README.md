# 아침 방송 관리 프로그램

신청곡 검열, 방송 편성, 대본, 시간표와 급식표를 관리하는 브라우저 프로그램입니다.

## 파일 구성

- `index.html` 화면 구조
- `css/` 화면 스타일. 기존 스타일 적용 순서를 유지합니다.
- `js/` 화면 기능과 데이터 처리. 기존 스크립트 실행 순서를 유지합니다.
- `serve.cjs` 로컬 웹 서버와 TJ·Deezer·국내 차트 연동
- `start.cmd` Windows 실행 파일

## 로컬 실행

Node.js 20 이상을 설치한 뒤 Windows에서 `start.cmd`를 실행합니다.
터미널에서는 `node serve.cjs`를 실행하고
http://127.0.0.1:8765/index.html 에 접속합니다.
서버를 사용하는 동안 터미널을 열어 둡니다.

## GitHub에 올리기

이 폴더 **안의 파일과 폴더 전체**를 저장소 루트에 올립니다.
GitHub Pages를 사용하려면 저장소 Settings → Pages에서 배포할 브랜치와
루트 폴더를 선택합니다. `.nojekyll` 파일도 함께 올립니다.

GitHub Pages는 정적 파일을 제공합니다. 화면과 브라우저 내 저장 기능은
사용할 수 있지만 `serve.cjs`는 실행되지 않습니다. TJ·Deezer·국내 차트
통합 조회는 현재 로컬 서버에서 사용합니다. Spotify 연결도 현재 등록된
로컬 Redirect URI에 맞춰져 있습니다. Pages에서 모든 기능을 쓰려면
별도 서버 배포 및 Spotify Redirect URI 변경이 필요합니다.

## 검색

신청곡 입력란의 통합 곡·가사 검색에서 TJ 교정 후보를 확인합니다.
곡 정보는 Spotify → Deezer → MusicBrainz 순으로 조회합니다.
국내 차트는 앞선 검색에 일치 후보가 없을 때 사용합니다.
가사는 선택한 곡을 기준으로 LRCLIB에서 조회합니다.

Spotify는 앱 연결이 필요하며 개인용 API 접근에는 Premium 요건이 있습니다.
연결하지 않으면 Deezer로 넘어갑니다. 국내 차트는 별도의
[Korea Music Chart API](https://github.com/max-jang/korea-music-chart-api-kotlin)
서버가 기본 포트 8080에서 실행 중이어야 합니다.
다른 주소는 `KOREA_CHART_BASE` 환경 변수로 지정할 수 있습니다.
외부 API의 실제 응답과 서비스 이용 조건은 각 제공자에 따라 달라집니다.

## 데이터

브라우저 저장 데이터는 접속 주소별로 분리됩니다. 주소를 바꿀 때는
기존 프로그램에서 백업한 다음 새 주소에서 복원합니다.
공개 저장소에 올리기 전에는 HTML과 포함된 자료에 개인정보가 있는지 확인합니다.
