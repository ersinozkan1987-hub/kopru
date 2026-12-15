; Kaldırırken Windows açılışında başlatma kaydı da silinir (program her zaman açılışta başlar).
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "SYDV Mesaj"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "SYDV Mesaj"
!macroend

; Kurulum yalnızca kullanıcının kendi klasörüne yapılır; sihirbaz "kimler için kurulsun" diye sormaz. "Herkes için"
; kurulum Program Files altına kurar: her güncelleme Windows'un yönetici onayını ister, onay verilmezse program
; kapalı kalır. Bilgisayarda yalnızca eskiden kalma bir "herkes için" kurulum varsa onun üzerine kurulur (yanına
; ikinci bir kopya kurulmaz); kullanıcıya çevirmek için önce o kaldırılır. Kaldırıcı bu kuralın dışındadır: iki kurulum
; da varsa hangisinin kaldırılacağını sormayı sürdürür.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} $hasPerMachineInstallation == "1"
    ${andIf} $hasPerUserInstallation != "1"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  !endif
!macroend

; Program "Köprü" adını aldı (iç ad SYDV Mesaj kaldı): eski adla oluşmuş kısayollar silinir.
!macro customInstall
  Delete "$DESKTOP\SYDV Mesaj.lnk"
  Delete "$SMPROGRAMS\SYDV Mesaj.lnk"
!macroend
