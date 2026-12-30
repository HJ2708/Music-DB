
var featureGuideKey="home";
var featureGuideTexts={
 home:["홈","• 기능 카드 클릭 → 해당 화면 이동\n• 상단 🔍 검색 (Ctrl+K) → 전체 통합 검색\n• 상단 📅 → 방송 캘린더\n• 상단 ⚙ → 전체 설정\n• 저장 방식: 이 기기·브라우저 전용\n  - 폰↔PC·다른 주소 자동 공유 안 됨\n  - 이동·삭제 전 백업 권장"],
 music:["아침 방송 음악","• 신청곡 목록: 등록 · 검열(✓/△/✕) · 재생(○/✕) · 사연 · 쿨타임\n  - 삭제는 두 번 누르기 · 재생 표시 곡은 삭제 불가\n• 검열 결과 목록: 기준 저장소 · 엑셀 넣기 · 곡 링크 · 자동 가사(LRCLIB)\n• 이벤트 목록: 학급별 신청 · 메모 · 통계 · 리포트\n• 방송 편성: 대기열 · 방송 모드 시작 · 편성표 복사\n• 대시보드: 월별 추이 · 인기 곡/반 · 월간 리포트\n• 대본·프롬프터: 대본 생성 · 템플릿 · 프롬프터 진행"],
 club:["방송반 정보","• 기본 정보: 입력 시 자동 저장\n• 인수인계: 서식 메모(B·1.·•·-) · 첨부 파일(1개 2MB·전체 3MB·10개)\n• 방송 일지: 체크리스트 관리 · 최근 일지 확인"],
 board:["보드","• 공지: 주요 안내 등록 (홈 상단 표시 설정 가능)\n• 할 일: 업무 등록 · 완료 체크\n• 메모: 간단 기록 보관 · 수정 · 삭제"],
 files:["파일 저장","• 백업·복원\n  - 엑셀·텍스트 백업/복원\n  - 보관함 동시 저장 · 자동 백업 파일 지정\n• 파일 보관함\n  - 업로드 · 미리보기 · 내려받기 · ZIP 받기\n  - 전체 저장 용량 확인"]
};
function openFeatureGuide(key){
 featureGuideKey=key;var t=featureGuideTexts[key]||featureGuideTexts.home;
 document.getElementById("featureGuideTitle").textContent=t[0]+" 사용 안내 메모";
 document.getElementById("featureGuideText").textContent=t[1];
 document.getElementById("featureGuideMemo").value=(settings.featureGuideMemos||{})[key]||"";
 document.getElementById("featureGuideStatus").textContent="";openD("featureGuideDlg");
}
function saveFeatureGuide(){
 settings.featureGuideMemos=settings.featureGuideMemos||{};
 settings.featureGuideMemos[featureGuideKey]=document.getElementById("featureGuideMemo").value;
 saveSettings();document.getElementById("featureGuideStatus").textContent="메모 저장 완료";
}
