// ============================================================
// dsh-chime-alerts · 客户端半（Client half）— v0.5.10
// 动态 Cordis 插件的客户端代码（函数体，直接粘进 cordis_define 的 code.client）
// v0.4.6：新增第十个事件「插件授权」（pluginapproval，独立配置，默认短叮咚）
// v0.5.8：动态版逻辑无需改动（事件检测全在宿主半经 harness 桥 pull）；
//         本版本修的是宿主半的 DSH 0.1.5 契约漂移，动态安装自动受益。
// ============================================================
return {
  inject: ['timer', 'locale'],
  apply(ctx) {
    const slots = ctx.get('slots')
    if (slots === undefined) return

    // ---- i18n：支持 DSH 的 8 种界面语言（与 dsh-tts-studio 同一套做法）----
    const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
    function langTag(raw) {
      const base = String(raw === undefined || raw === null ? '' : raw).toLowerCase().split(/[-_]/)[0]
      return LOCALES.indexOf(base) >= 0 ? base : 'en'
    }
    const navLang = (typeof navigator !== 'undefined' && navigator.language) ? String(navigator.language) : 'zh'
    let LANG = langTag(navLang)
    // v0.5.10：语言以 DSH locale 服务为准（navigator.language 在「英文界面 + 中文系统」下会误判）
    let localeSvc = null
    function syncLang() {
      try {
        if (localeSvc === null) return
        const snap = localeSvc.getLocale()
        if (snap !== null && snap !== undefined && typeof snap.active === 'string') {
          LANG = langTag(snap.active)
        }
      } catch (err) {}
    }
    // 与 dsh-tts-studio 相同：中文为源文、英文为字典键，缺译回落英文。
    const MESSAGES = {
      ja: {
        ' (master off)': ' (マスターオフ)',
        ' events will alert': ' 件のイベントでアラートが鳴ります',
        ' matched / ': ' 件一致 / ',
        ' rows / ': ' 行 / ',
        ' shown': ' 件表示',
        ' · Sound alert': ' · サウンドアラート',
        'Abrupt · sudden stop': 'Abrupt · 突然の停止',
        'All off': 'すべてオフ',
        'All on': 'すべてオン',
        'Ask · rising pair': 'Ask · 上昇する2音',
        'Background': 'Background',
        'Basso': 'Basso',
        'Beep': 'ビープ',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'ブラウザのサウンド',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'キャンセル',
        'Channels': 'チャンネル',
        'Chimes': 'Chimes',
        'Collapse': '折りたたむ',
        'Complete': '完了',
        'Could not save to browser storage (quota?): ': 'ブラウザのストレージに保存できませんでした（容量不足？）： ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'カスタムサウンド · ',
        'Custom sound…': 'カスタムサウンド…',
        'Default': 'デフォルト',
        'Diagnostics': '診断',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · 短いチャイム',
        'Doorbell · slow chime': 'Doorbell · ゆっくりしたチャイム',
        'Dynamic build': '動的ビルド',
        'Dynamic build v0.6.2': '動的ビルド v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': '有効化',
        'Enable host alerts?': 'ホストのアラートを有効にしますか？',
        'Error': 'エラー',
        'Events seen': '受信イベント',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': '各イベントはオフから始まります（ホストのみ。ブラウザのサウンドは影響を受けません）。その後でビープか通知を選んでください。',
        'Exclamation': 'Exclamation',
        'Expand': '展開',
        'Failed to save audio locally (no-fs)': '音声をローカルに保存できませんでした（no-fs）',
        'Fall · quiet descent': 'Fall · 静かな下降',
        'Foreground': 'Foreground',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'ホストのアラート',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'ホストのアラート設定はホストのディスクに保存され、カスタム音声はブラウザ側に保存されます（3MB以下）。',
        'Host beep': 'ホストのビープ',
        'Host boot': 'ホスト起動',
        'Host capability': 'ホストの機能',
        'Host endpoint': 'ホストのエンドポイント',
        'Host sound': 'ホストのサウンド',
        'Human action needed': '対応が必要',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': '避けたい場合はビープのみを使ってください。ビープは音を鳴らすだけで、システム通知には一切触れません。',
        'Important': '重要',
        'Information': 'Information',
        'Language': '言語',
        'Level': 'レベル',
        'Local storage: ': 'ローカルストレージ： ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'ミュート',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'ミュートしたワークスペースは無音のまま、サイドバーの行にマークが付きます。',
        'No double alert': '二重アラートなし',
        'Normal': '通常',
        'Notification permission': '通知の許可',
        'Notify': '通知',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': '通知はOSの通知インターフェースを経由するため、セキュリティソフトにブロックされることがあります。このプラグインを信頼する場合は一度許可してください。',
        'Off': 'オフ',
        'On': 'オン',
        'Other notifications': 'その他の通知',
        'Per event': 'イベントごと',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'どちらか1つを選んでください。ビープか通知を選ぶと、イベントはホストに渡されます。ブラウザは既定でも再生されるため、ホスト側だけ残すには重複排除を有効にしてください',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'このブラウザのサウンドを試聴',
        'Preview this host sound': 'このホストのサウンドを試聴',
        'Primary notifications': '主要な通知',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'リセット',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · 静かなチャイム',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'セキュリティソフトがシステム通知をブロックすることがあります。このプラグインを信頼する場合は一度許可してください。',
        'Send a test notification': 'テスト通知を送信',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': '設定はブラウザに、音声はディスクに保存されます。ページを閉じているときは、ホストのアラートだけが鳴ります。',
        'Settled · descending close': 'Settled · 下降して終わる',
        'Silent': '無音',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'サウンドアラート',
        'Sound alerts': 'サウンドアラート',
        'Static build': '静的ビルド',
        'Static build v0.6.2': '静的ビルド v0.6.2',
        'Storage': 'ストレージ',
        'Stuck · low repeated tones': 'Stuck · 低い音の繰り返し',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · 単発のやわらかい音',
        'The card switch decides whether it alerts': 'カードのスイッチでアラートの有無が決まります',
        'This page is on another device, so nothing is deduplicated': 'このページは別のデバイスにあるため、重複排除は行われません',
        'This page runs on the host machine — turning it on keeps only the host alert': 'このページはホストマシン上で動作しているため、オンにするとホストのアラートだけが残ります',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'このワークスペースはミュートされています（設定 → サウンドアラートで解除してください）',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · クレッシェンドのアルペジオ',
        'Turn a channel off and it stops entirely': 'チャンネルをオフにすると完全に停止します',
        'UAC': 'UAC',
        'Volume': '音量',
        'Warning': 'Warning',
        'Web notifications': 'Web通知',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'ワークスペースのマーク',
        'Workspace mute': 'ワークスペースのミュート',
        'Workspace “': 'ワークスペース「',
        'available': '利用可',
        'beep available': 'ビープ利用可',
        'beep unavailable': 'ビープ利用不可',
        'bound': 'バインド済み',
        'connected /events': '接続済み /events',
        'unavailable': '利用不可',
        'unbound': '未バインド',
        'unknown': '不明',
        '”: ': '」： ',
      },
      es: {
        ' (master off)': ' (maestro desactivado)',
        ' events will alert': ' eventos alertarán',
        ' matched / ': ' coincidencias / ',
        ' rows / ': ' filas / ',
        ' shown': ' mostradas',
        ' · Sound alert': ' · Alerta sonora',
        'Abrupt · sudden stop': 'Abrupt · parada súbita',
        'All off': 'Desactivar todo',
        'All on': 'Activar todo',
        'Ask · rising pair': 'Ask · par ascendente',
        'Background': 'Segundo plano',
        'Basso': 'Basso',
        'Beep': 'Beep',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Sonido del navegador',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Cancelar',
        'Channels': 'Canales',
        'Chimes': 'Chimes',
        'Collapse': 'Contraer',
        'Complete': 'Complete',
        'Could not save to browser storage (quota?): ': 'No se pudo guardar en el almacenamiento del navegador (¿cuota?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Sonido personalizado · ',
        'Custom sound…': 'Sonido personalizado…',
        'Default': 'Predeterminado',
        'Diagnostics': 'Diagnóstico',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · repique rápido',
        'Doorbell · slow chime': 'Doorbell · repique lento',
        'Dynamic build': 'Compilación dinámica',
        'Dynamic build v0.6.2': 'Compilación dinámica v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Activar',
        'Enable host alerts?': '¿Activar las alertas del host?',
        'Error': 'Error',
        'Events seen': 'Eventos detectados',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Cada evento empieza en Desactivado (solo el host; el sonido del navegador no se ve afectado); después se elige Beep o Notify.',
        'Exclamation': 'Exclamation',
        'Expand': 'Expandir',
        'Failed to save audio locally (no-fs)': 'No se pudo guardar el audio localmente (no-fs)',
        'Fall · quiet descent': 'Fall · descenso suave',
        'Foreground': 'Primer plano',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Alerta del host',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'La configuración de las alertas del host se guarda en el disco del host; el audio personalizado, en el navegador (≤3MB).',
        'Host beep': 'Pitido del host',
        'Host boot': 'Arranque del host',
        'Host capability': 'Capacidad del host',
        'Host endpoint': 'Endpoint del host',
        'Host sound': 'Sonido del host',
        'Human action needed': 'Requiere acción humana',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Si se prefiere evitarlo, basta con usar Beep: solo reproduce un sonido y nunca toca las notificaciones del sistema.',
        'Important': 'Importante',
        'Information': 'Information',
        'Language': 'Idioma',
        'Level': 'Nivel',
        'Local storage: ': 'Almacenamiento local: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'Silenciado',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Los espacios de trabajo silenciados se mantienen en silencio; sus filas de la barra lateral muestran una marca.',
        'No double alert': 'Sin alerta duplicada',
        'Normal': 'Normal',
        'Notification permission': 'Permiso de notificaciones',
        'Notify': 'Notify',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Notify pasa por la interfaz de notificaciones del sistema operativo y el software de seguridad podría bloquearlo. Conviene permitirlo una vez si el plugin es de confianza.',
        'Off': 'Desactivado',
        'On': 'Activado',
        'Other notifications': 'Otras notificaciones',
        'Per event': 'Por evento',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Hay que elegir una sola; beep o notify entregan el evento al host. El navegador sigue sonando de forma predeterminada; con la deduplicación activada solo queda la del host',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Previsualizar este sonido del navegador',
        'Preview this host sound': 'Previsualizar este sonido del host',
        'Primary notifications': 'Notificaciones principales',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Restablecer',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · repique suave',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'El software de seguridad podría bloquear las notificaciones del sistema; conviene permitirlo una vez si el plugin es de confianza.',
        'Send a test notification': 'Enviar una notificación de prueba',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'La configuración está en el navegador y el audio en el disco; con la página cerrada solo se activan las alertas del host.',
        'Settled · descending close': 'Settled · cierre descendente',
        'Silent': 'Sin sonido',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Alertas sonoras',
        'Sound alerts': 'Alertas sonoras',
        'Static build': 'Compilación estática',
        'Static build v0.6.2': 'Compilación estática v0.6.2',
        'Storage': 'Almacenamiento',
        'Stuck · low repeated tones': 'Stuck · tonos graves repetidos',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · nota suave única',
        'The card switch decides whether it alerts': 'El interruptor de la tarjeta decide si alerta',
        'This page is on another device, so nothing is deduplicated': 'Esta página está en otro dispositivo, así que no se deduplica nada',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Esta página se ejecuta en la máquina del host; al activarlo solo se conserva la alerta del host',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Este espacio de trabajo está silenciado (se desactiva en Ajustes → Alertas sonoras)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · arpegio en crescendo',
        'Turn a channel off and it stops entirely': 'Al desactivar un canal, deja de sonar por completo',
        'UAC': 'UAC',
        'Volume': 'Volumen',
        'Warning': 'Warning',
        'Web notifications': 'Notificaciones web',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Marcas de espacios de trabajo',
        'Workspace mute': 'Silencio de espacios de trabajo',
        'Workspace “': 'Espacio de trabajo “',
        'available': 'disponible',
        'beep available': 'pitido disponible',
        'beep unavailable': 'pitido no disponible',
        'bound': 'vinculado',
        'connected /events': 'conectado a /events',
        'unavailable': 'no disponible',
        'unbound': 'sin vincular',
        'unknown': 'desconocido',
        '”: ': '”: ',
      },
      fr: {
        ' (master off)': ' (principal désactivé)',
        ' events will alert': ' événements déclencheront une alerte',
        ' matched / ': ' correspondants / ',
        ' rows / ': ' lignes / ',
        ' shown': ' affichés',
        ' · Sound alert': ' · Alerte sonore',
        'Abrupt · sudden stop': 'Abrupt · arrêt soudain',
        'All off': 'Tout désactiver',
        'All on': 'Tout activer',
        'Ask · rising pair': 'Ask · paire montante',
        'Background': 'Arrière-plan',
        'Basso': 'Basso',
        'Beep': 'Bip',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Son du navigateur',
        'Calendar Notify': 'Notification de calendrier',
        'Cancel': 'Annuler',
        'Channels': 'Canaux',
        'Chimes': 'Chimes',
        'Collapse': 'Réduire',
        'Complete': 'Terminé',
        'Could not save to browser storage (quota?): ': 'Impossible d\'enregistrer dans le stockage du navigateur (quota atteint ?) : ',
        'Critical Stop': 'Arrêt critique',
        'Custom sound · ': 'Son personnalisé · ',
        'Custom sound…': 'Son personnalisé…',
        'Default': 'Par défaut',
        'Diagnostics': 'Diagnostic',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · carillon rapide',
        'Doorbell · slow chime': 'Doorbell · carillon lent',
        'Dynamic build': 'Build dynamique',
        'Dynamic build v0.6.2': 'Build dynamique v0.6.2',
        'Email Notify': 'Notification d\'e-mail',
        'Enable': 'Activer',
        'Enable host alerts?': 'Activer les alertes de l\'hôte ?',
        'Error': 'Erreur',
        'Events seen': 'Événements détectés',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Chaque événement démarre sur Désactivé (hôte uniquement ; le son du navigateur n\'est pas concerné) ; choisissez ensuite Bip ou Notifier.',
        'Exclamation': 'Exclamation',
        'Expand': 'Développer',
        'Failed to save audio locally (no-fs)': 'Impossible d\'enregistrer l\'audio localement (no-fs)',
        'Fall · quiet descent': 'Fall · descente douce',
        'Foreground': 'Premier plan',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Insertion de matériel',
        'Hardware Remove': 'Retrait de matériel',
        'Hero': 'Hero',
        'Host alert': 'Alerte de l\'hôte',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'Les réglages des alertes de l\'hôte résident sur le disque de l\'hôte ; l\'audio personnalisé reste dans le navigateur (≤3 Mo).',
        'Host beep': 'Bip de l\'hôte',
        'Host boot': 'Démarrage de l\'hôte',
        'Host capability': 'Capacité de l\'hôte',
        'Host endpoint': 'Point de terminaison de l\'hôte',
        'Host sound': 'Son de l\'hôte',
        'Human action needed': 'Action humaine requise',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Si vous préférez éviter, utilisez uniquement Bip : il joue simplement un son et ne touche jamais aux notifications système.',
        'Important': 'Important',
        'Information': 'Information',
        'Language': 'Langue',
        'Level': 'Niveau',
        'Local storage: ': 'Stockage local : ',
        'Login': 'Connexion',
        'Logoff': 'Fermeture de session',
        'Logon': 'Ouverture de session',
        'Message': 'Message',
        'Muted': 'Muet',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Les espaces de travail muets restent silencieux ; une marque apparaît sur leur ligne dans la barre latérale.',
        'No double alert': 'Pas de double alerte',
        'Normal': 'Normal',
        'Notification permission': 'Autorisation de notification',
        'Notify': 'Notifier',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Notifier passe par l\'interface de notification du système et peut être bloqué par un logiciel de sécurité. Autorisez-le une fois si vous faites confiance à ce plugin.',
        'Off': 'Désactivé',
        'On': 'Activé',
        'Other notifications': 'Autres notifications',
        'Per event': 'Par événement',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Choisissez-en un ; bip ou notifier confie l\'événement à l\'hôte. Le navigateur joue toujours par défaut — activez la déduplication pour ne garder que celui de l\'hôte',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Prévisualiser ce son du navigateur',
        'Preview this host sound': 'Prévisualiser ce son de l\'hôte',
        'Primary notifications': 'Notifications principales',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Corbeille',
        'Reset': 'Réinitialiser',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · carillon discret',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Un logiciel de sécurité peut bloquer les notifications système ; autorisez-les une fois si vous faites confiance à ce plugin.',
        'Send a test notification': 'Envoyer une notification de test',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Réglages dans le navigateur, audio sur le disque ; page fermée, seules les alertes de l\'hôte se déclenchent.',
        'Settled · descending close': 'Settled · conclusion descendante',
        'Silent': 'Silencieux',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Alertes sonores',
        'Sound alerts': 'Alertes sonores',
        'Static build': 'Build statique',
        'Static build v0.6.2': 'Build statique v0.6.2',
        'Storage': 'Stockage',
        'Stuck · low repeated tones': 'Stuck · notes graves répétées',
        'Submarine': 'Submarine',
        'System Notify': 'Notification système',
        'Tap · single soft note': 'Tap · note douce unique',
        'The card switch decides whether it alerts': 'L\'interrupteur de la carte décide si l\'alerte se déclenche',
        'This page is on another device, so nothing is deduplicated': 'Cette page est sur un autre appareil, donc rien n\'est dédupliqué',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Cette page s\'exécute sur la machine hôte — l\'activer ne conserve que l\'alerte de l\'hôte',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Cet espace de travail est muet (désactivez-le dans Réglages → Alertes sonores)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · arpège en crescendo',
        'Turn a channel off and it stops entirely': 'Désactivez un canal et il s\'arrête complètement',
        'UAC': 'UAC',
        'Volume': 'Volume',
        'Warning': 'Avertissement',
        'Web notifications': 'Notifications web',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Marques d\'espace de travail',
        'Workspace mute': 'Sourdine des espaces de travail',
        'Workspace “': 'Espace de travail « ',
        'available': 'disponible',
        'beep available': 'bip disponible',
        'beep unavailable': 'bip indisponible',
        'bound': 'lié',
        'connected /events': 'connecté /events',
        'unavailable': 'indisponible',
        'unbound': 'non lié',
        'unknown': 'inconnu',
        '”: ': ' » : ',
      },
      de: {
        ' (master off)': ' (Hauptschalter aus)',
        ' events will alert': ' Ereignisse lösen einen Alarm aus',
        ' matched / ': ' Treffer / ',
        ' rows / ': ' Zeilen / ',
        ' shown': ' angezeigt',
        ' · Sound alert': ' · Klangalarm',
        'Abrupt · sudden stop': 'Abrupt · plötzlicher Stopp',
        'All off': 'Alle aus',
        'All on': 'Alle an',
        'Ask · rising pair': 'Ask · aufsteigendes Paar',
        'Background': 'Background',
        'Basso': 'Basso',
        'Beep': 'Beep',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Browser-Sound',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Abbrechen',
        'Channels': 'Kanäle',
        'Chimes': 'Chimes',
        'Collapse': 'Einklappen',
        'Complete': 'Complete',
        'Could not save to browser storage (quota?): ': 'Speichern im Browser-Speicher fehlgeschlagen (Kontingent?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Eigener Sound · ',
        'Custom sound…': 'Eigener Sound…',
        'Default': 'Standard',
        'Diagnostics': 'Diagnose',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · kurzes Läuten',
        'Doorbell · slow chime': 'Doorbell · langsames Läuten',
        'Dynamic build': 'Dynamischer Build',
        'Dynamic build v0.6.2': 'Dynamischer Build v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Aktivieren',
        'Enable host alerts?': 'Host-Alarme aktivieren?',
        'Error': 'Error',
        'Events seen': 'Gesehene Ereignisse',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Jedes Ereignis startet auf Aus (nur Host; der Browser-Sound ist nicht betroffen); danach Beep oder Benachrichtigen wählen.',
        'Exclamation': 'Exclamation',
        'Expand': 'Ausklappen',
        'Failed to save audio locally (no-fs)': 'Audio lokal speichern fehlgeschlagen (no-fs)',
        'Fall · quiet descent': 'Fall · leiser Abstieg',
        'Foreground': 'Foreground',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Host-Alarm',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'Host-Alarm-Einstellungen liegen auf der Host-Festplatte; eigenes Audio im Browser (≤ 3 MB).',
        'Host beep': 'Host-Beep',
        'Host boot': 'Host-Start',
        'Host capability': 'Host-Fähigkeit',
        'Host endpoint': 'Host-Endpunkt',
        'Host sound': 'Host-Sound',
        'Human action needed': 'Eingreifen erforderlich',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Wer das nicht möchte, nutzt nur Beep: spielt lediglich einen Ton ab und greift nie auf Systembenachrichtigungen zu.',
        'Important': 'Important',
        'Information': 'Information',
        'Language': 'Sprache',
        'Level': 'Stufe',
        'Local storage: ': 'Lokaler Speicher: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'Stumm',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Stumme Arbeitsbereiche bleiben still; ihre Einträge in der Seitenleiste zeigen eine Markierung.',
        'No double alert': 'Kein doppelter Alarm',
        'Normal': 'Normal',
        'Notification permission': 'Benachrichtigungsberechtigung',
        'Notify': 'Benachrichtigen',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Benachrichtigen läuft über die Benachrichtigungsschnittstelle des Betriebssystems und kann von Sicherheitssoftware blockiert werden. Bei Vertrauen in dieses Plugin einmal erlauben.',
        'Off': 'Aus',
        'On': 'An',
        'Other notifications': 'Andere Benachrichtigungen',
        'Per event': 'Pro Ereignis',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Eines wählen; Beep oder Benachrichtigen übergibt das Ereignis an den Host. Standardmäßig spielt der Browser weiterhin — Deduplizierung aktivieren, um nur den Host-Alarm zu behalten',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Diesen Browser-Sound anhören',
        'Preview this host sound': 'Diesen Host-Sound anhören',
        'Primary notifications': 'Primäre Benachrichtigungen',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Zurücksetzen',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · leises Läuten',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Sicherheitssoftware kann Systembenachrichtigungen blockieren; bei Vertrauen in dieses Plugin einmal erlauben.',
        'Send a test notification': 'Testbenachrichtigung senden',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Einstellungen im Browser, Audio auf der Festplatte; bei geschlossener Seite lösen nur Host-Alarme aus.',
        'Settled · descending close': 'Settled · fallender Ausklang',
        'Silent': 'Lautlos',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Klangalarme',
        'Sound alerts': 'Klangalarme',
        'Static build': 'Statischer Build',
        'Static build v0.6.2': 'Statischer Build v0.6.2',
        'Storage': 'Speicher',
        'Stuck · low repeated tones': 'Stuck · tiefe wiederholte Töne',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · einzelner sanfter Ton',
        'The card switch decides whether it alerts': 'Der Schalter auf der Karte entscheidet, ob ein Alarm ausgelöst wird',
        'This page is on another device, so nothing is deduplicated': 'Diese Seite läuft auf einem anderen Gerät, daher wird nichts dedupliziert',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Diese Seite läuft auf dem Host-Rechner — beim Aktivieren bleibt nur der Host-Alarm',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Dieser Arbeitsbereich ist stummgeschaltet (aufheben unter Einstellungen → Klangalarme)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · anschwellendes Arpeggio',
        'Turn a channel off and it stops entirely': 'Wird ein Kanal ausgeschaltet, endet er vollständig',
        'UAC': 'UAC',
        'Volume': 'Lautstärke',
        'Warning': 'Warning',
        'Web notifications': 'Web-Benachrichtigungen',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Markierungen pro Arbeitsbereich',
        'Workspace mute': 'Arbeitsbereich stumm',
        'Workspace “': 'Arbeitsbereich „',
        'available': 'verfügbar',
        'beep available': 'Beep verfügbar',
        'beep unavailable': 'Beep nicht verfügbar',
        'bound': 'gebunden',
        'connected /events': 'verbunden /events',
        'unavailable': 'nicht verfügbar',
        'unbound': 'nicht gebunden',
        'unknown': 'unbekannt',
        '”: ': '“: ',
      },
      ru: {
        ' (master off)': ' (общий выкл.)',
        ' events will alert': ' событий с оповещением',
        ' matched / ': ' совпало / ',
        ' rows / ': ' строк / ',
        ' shown': ' показано',
        ' · Sound alert': ' · Звуковое оповещение',
        'Abrupt · sudden stop': 'Abrupt · резкая остановка',
        'All off': 'Всё выкл.',
        'All on': 'Всё вкл.',
        'Ask · rising pair': 'Ask · восходящая пара',
        'Background': 'Фон',
        'Basso': 'Basso',
        'Beep': 'Сигнал',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Звук браузера',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Отмена',
        'Channels': 'Каналы',
        'Chimes': 'Chimes',
        'Collapse': 'Свернуть',
        'Complete': 'Complete',
        'Could not save to browser storage (quota?): ': 'Не удалось сохранить в хранилище браузера (квота?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Свой звук · ',
        'Custom sound…': 'Свой звук…',
        'Default': 'По умолчанию',
        'Diagnostics': 'Диагностика',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · быстрый перезвон',
        'Doorbell · slow chime': 'Doorbell · медленный перезвон',
        'Dynamic build': 'Динамическая сборка',
        'Dynamic build v0.6.2': 'Динамическая сборка v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Включить',
        'Enable host alerts?': 'Включить оповещения хоста?',
        'Error': 'Ошибка',
        'Events seen': 'Замечено событий',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Каждое событие начинается с «Выкл.» (только хост; на звук браузера это не влияет); затем выберите «Сигнал» или «Уведомление».',
        'Exclamation': 'Exclamation',
        'Expand': 'Развернуть',
        'Failed to save audio locally (no-fs)': 'Не удалось сохранить звук локально (no-fs)',
        'Fall · quiet descent': 'Fall · тихое нисхождение',
        'Foreground': 'Передний план',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Оповещение хоста',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'Настройки оповещений хоста хранятся на диске хоста; свой звук — в браузере (≤3 МБ).',
        'Host beep': 'Сигнал хоста',
        'Host boot': 'Загрузка хоста',
        'Host capability': 'Возможности хоста',
        'Host endpoint': 'Эндпоинт хоста',
        'Host sound': 'Звук хоста',
        'Human action needed': 'Нужно действие человека',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Если не хотите, используйте только «Сигнал»: он просто проигрывает звук и не трогает системные уведомления.',
        'Important': 'Важное',
        'Information': 'Информация',
        'Language': 'Язык',
        'Level': 'Уровень',
        'Local storage: ': 'Локальное хранилище: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Сообщение',
        'Muted': 'Приглушено',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Приглушённые рабочие области остаются без звука; в строках боковой панели есть отметка.',
        'No double alert': 'Без двойного оповещения',
        'Normal': 'Обычный',
        'Notification permission': 'Разрешение на уведомления',
        'Notify': 'Уведомление',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': '«Уведомление» идёт через системный интерфейс уведомлений и может блокироваться защитным ПО. Разрешите один раз, если доверяете этому плагину.',
        'Off': 'Выкл.',
        'On': 'Вкл.',
        'Other notifications': 'Другие уведомления',
        'Per event': 'Для каждого события',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Выберите один вариант; «Сигнал» или «Уведомление» передаёт событие хосту. Браузер по умолчанию всё равно проигрывает звук — включите дедупликацию, чтобы осталось только оповещение хоста',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Прослушать этот звук браузера',
        'Preview this host sound': 'Прослушать этот звук хоста',
        'Primary notifications': 'Основные уведомления',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Сбросить',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · тихий перезвон',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Защитное ПО может блокировать системные уведомления; разрешите один раз, если доверяете этому плагину.',
        'Send a test notification': 'Отправить тестовое уведомление',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Настройки в браузере, звук на диске; при закрытой странице срабатывают только оповещения хоста.',
        'Settled · descending close': 'Settled · нисходящее завершение',
        'Silent': 'Без звука',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Звуковые оповещения',
        'Sound alerts': 'Звуковые оповещения',
        'Static build': 'Статическая сборка',
        'Static build v0.6.2': 'Статическая сборка v0.6.2',
        'Storage': 'Хранилище',
        'Stuck · low repeated tones': 'Stuck · низкие повторяющиеся тоны',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · одна мягкая нота',
        'The card switch decides whether it alerts': 'Переключатель на карточке решает, будет ли оповещение',
        'This page is on another device, so nothing is deduplicated': 'Эта страница на другом устройстве, поэтому дедупликация не выполняется',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Эта страница работает на машине-хосте — при включении останется только оповещение хоста',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Эта рабочая область приглушена (отключите в разделе «Настройки» → «Звуковые оповещения»)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · нарастающее арпеджио',
        'Turn a channel off and it stops entirely': 'Отключите канал — и оповещения по нему прекратятся полностью',
        'UAC': 'UAC',
        'Volume': 'Громкость',
        'Warning': 'Предупреждение',
        'Web notifications': 'Веб-уведомления',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Метки рабочих областей',
        'Workspace mute': 'Приглушение рабочей области',
        'Workspace “': 'Рабочая область «',
        'available': 'доступно',
        'beep available': 'сигнал доступен',
        'beep unavailable': 'сигнал недоступен',
        'bound': 'привязано',
        'connected /events': 'подключено /events',
        'unavailable': 'недоступно',
        'unbound': 'не привязано',
        'unknown': 'неизвестно',
        '”: ': '»: ',
      },
      pt: {
        ' (master off)': ' (geral desligado)',
        ' events will alert': ' eventos terão alerta',
        ' matched / ': ' correspondidos / ',
        ' rows / ': ' linhas / ',
        ' shown': ' exibidos',
        ' · Sound alert': ' · Alerta sonoro',
        'Abrupt · sudden stop': 'Abrupt · parada súbita',
        'All off': 'Desligar tudo',
        'All on': 'Ligar tudo',
        'Ask · rising pair': 'Ask · par ascendente',
        'Background': 'Background',
        'Basso': 'Basso',
        'Beep': 'Beep',
        'Bell': 'Bell',
        'Blow': 'Blow',
        'Browser sound': 'Som do navegador',
        'Calendar Notify': 'Calendar Notify',
        'Cancel': 'Cancelar',
        'Channels': 'Canais',
        'Chimes': 'Chimes',
        'Collapse': 'Recolher',
        'Complete': 'Concluído',
        'Could not save to browser storage (quota?): ': 'Não foi possível salvar no armazenamento do navegador (cota?): ',
        'Critical Stop': 'Critical Stop',
        'Custom sound · ': 'Som personalizado · ',
        'Custom sound…': 'Som personalizado…',
        'Default': 'Padrão',
        'Diagnostics': 'Diagnóstico',
        'Ding': 'Ding',
        'Doorbell · quick chime': 'Doorbell · carrilhão rápido',
        'Doorbell · slow chime': 'Doorbell · carrilhão lento',
        'Dynamic build': 'Compilação dinâmica',
        'Dynamic build v0.6.2': 'Compilação dinâmica v0.6.2',
        'Email Notify': 'Email Notify',
        'Enable': 'Ativar',
        'Enable host alerts?': 'Ativar alertas do host?',
        'Error': 'Error',
        'Events seen': 'Eventos vistos',
        'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.': 'Cada evento começa em Desligado (somente no host; o som do navegador não é afetado); escolha Beep ou Notificar depois.',
        'Exclamation': 'Exclamation',
        'Expand': 'Expandir',
        'Failed to save audio locally (no-fs)': 'Falha ao salvar o áudio localmente (no-fs)',
        'Fall · quiet descent': 'Fall · descida discreta',
        'Foreground': 'Foreground',
        'Frog': 'Frog',
        'Glass': 'Glass',
        'Hardware Insert': 'Hardware Insert',
        'Hardware Remove': 'Hardware Remove',
        'Hero': 'Hero',
        'Host alert': 'Alerta do host',
        'Host alert settings live on host disk; custom audio in the browser (≤3MB).': 'As configurações de alerta do host ficam no disco do host; o áudio personalizado, no navegador (≤3MB).',
        'Host beep': 'Bip do host',
        'Host boot': 'Inicialização do host',
        'Host capability': 'Capacidade do host',
        'Host endpoint': 'Endpoint do host',
        'Host sound': 'Som do host',
        'Human action needed': 'Ação humana necessária',
        'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.': 'Se preferir, use apenas Beep: ele só toca um som e nunca mexe nas notificações do sistema.',
        'Important': 'Importante',
        'Information': 'Information',
        'Language': 'Idioma',
        'Level': 'Nível',
        'Local storage: ': 'Armazenamento local: ',
        'Login': 'Login',
        'Logoff': 'Logoff',
        'Logon': 'Logon',
        'Message': 'Message',
        'Muted': 'Silenciado',
        'Muted workspaces stay silent; their sidebar rows show a mark.': 'Workspaces silenciados ficam em silêncio; as linhas deles na barra lateral mostram uma marca.',
        'No double alert': 'Sem alerta duplicado',
        'Normal': 'Normal',
        'Notification permission': 'Permissão de notificação',
        'Notify': 'Notificar',
        'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.': 'Notificar passa pela interface de notificações do SO e pode ser bloqueado por softwares de segurança. Permita uma vez se confiar neste plugin.',
        'Off': 'Desligado',
        'On': 'Ligado',
        'Other notifications': 'Outras notificações',
        'Per event': 'Por evento',
        'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one': 'Escolha um; Beep ou Notificar entrega o evento ao host. O navegador ainda toca por padrão — ative a deduplicação para manter só o do host',
        'Ping': 'Ping',
        'Pop': 'Pop',
        'Preview this browser sound': 'Pré-ouvir este som do navegador',
        'Preview this host sound': 'Pré-ouvir este som do host',
        'Primary notifications': 'Notificações principais',
        'Purr': 'Purr',
        'Question': 'Question',
        'Recycle': 'Recycle',
        'Reset': 'Redefinir',
        'Ringout': 'Ringout',
        'Ripple · quiet chime': 'Ripple · carrilhão discreto',
        'Security software may block system notifications; allow it once if you trust this plugin.': 'Softwares de segurança podem bloquear notificações do sistema; permita uma vez se confiar neste plugin.',
        'Send a test notification': 'Enviar notificação de teste',
        'Settings in the browser, audio on disk; with the page closed only host alerts fire.': 'Configurações no navegador, áudio no disco; com a página fechada, só os alertas do host disparam.',
        'Settled · descending close': 'Settled · fecho descendente',
        'Silent': 'Silencioso',
        'Sosumi': 'Sosumi',
        'Sound Alerts': 'Alertas sonoros',
        'Sound alerts': 'Alertas sonoros',
        'Static build': 'Compilação estática',
        'Static build v0.6.2': 'Compilação estática v0.6.2',
        'Storage': 'Armazenamento',
        'Stuck · low repeated tones': 'Stuck · tons graves repetidos',
        'Submarine': 'Submarine',
        'System Notify': 'System Notify',
        'Tap · single soft note': 'Tap · nota única suave',
        'The card switch decides whether it alerts': 'O interruptor do cartão decide se ele alerta',
        'This page is on another device, so nothing is deduplicated': 'Esta página está em outro dispositivo, então nada é deduplicado',
        'This page runs on the host machine — turning it on keeps only the host alert': 'Esta página roda na máquina host — ativá-la mantém apenas o alerta do host',
        'This workspace is muted (turn it off in Settings → Sound alerts)': 'Este workspace está silenciado (desative em Configurações → Alertas sonoros)',
        'Tink': 'Tink',
        'Triumph · crescendo arpeggio': 'Triumph · arpejo em crescendo',
        'Turn a channel off and it stops entirely': 'Desligue um canal e ele para por completo',
        'UAC': 'UAC',
        'Volume': 'Volume',
        'Warning': 'Warning',
        'Web notifications': 'Notificações web',
        'Windows Default': 'Windows Default',
        'Windows Ding': 'Windows Ding',
        'Workspace marks': 'Marcas de workspace',
        'Workspace mute': 'Silenciar workspace',
        'Workspace “': 'Workspace “',
        'available': 'disponível',
        'beep available': 'bip disponível',
        'beep unavailable': 'bip indisponível',
        'bound': 'vinculado',
        'connected /events': 'conectado /events',
        'unavailable': 'indisponível',
        'unbound': 'não vinculado',
        'unknown': 'desconhecido',
        '”: ': '”: ',
      },
    }
    const T = (zh, en) => {
      if (LANG === 'zh') return zh
      const table = MESSAGES[LANG]
      return (table && table[en]) || en
    }
    // locale 服务可能晚于本插件挂载：任何时机都能接上（每 1.5s 的同步会用 bindLocale 重试）
    let localeBound = false
    function bindLocale(ctx) {
      try {
        if (localeSvc === null) {
          // locale 已在 inject 列表里，直接读 ctx.locale 即可（此前用 ctx.get 探测，
          // 服务晚挂载时会一直取不到，于是永远退回 navigator.language）
          if (typeof ctx.get === 'function') {
            const viaGet = ctx.get('locale')
            if (viaGet !== undefined && viaGet !== null) localeSvc = viaGet
          }
          if (localeSvc === null) {
            const direct = ctx.locale
            if (direct !== undefined && direct !== null) localeSvc = direct
          }
        }
        if (localeSvc === null || localeSvc === undefined) return
        const before = LANG
        syncLang()
        if (!localeBound && typeof localeSvc.subscribe === 'function') {
          ctx.effect(() => localeSvc.subscribe(() => {
            syncLang()
            try { if (typeof registerSettings === 'function') registerSettings() } catch (err) {}
            bump()
          }))
        }
        localeBound = true
        if (LANG !== before) {
          try { if (typeof registerSettings === 'function') registerSettings() } catch (e) {}
          bump()
        }
      } catch (err) {}
    }
    // 文案改成 getter：切换语言后无需重建对象
    function metaText(zhLabel, enLabel, zhDesc, enDesc) {
      return {
        get label() { return T(zhLabel, enLabel) },
        get desc() { return T(zhDesc, enDesc) }
      }
    }

    const KIND_META = {
      complete: metaText('任务完成', 'Task completed', 'Agent 完整结束一轮任务（回合正常完成）', 'Agent finished a full turn (normal completion)'),
      subcomplete: metaText('子任务完成', 'Subagent completed', '并行子代理任务完成（默认关闭，需要时打开）', 'A parallel subagent task finished (off by default, enable if needed)'),
      jobdone: metaText('后台任务完成', 'Background job done', '后台作业（如 shell 后台任务）执行完成', 'A background job (e.g. a shell background task) finished'),
      approval: metaText('需要授权', 'Approval needed', '出现需要你手动批准的操作时', 'When an operation requires your manual approval'),
      pluginapproval: metaText('插件授权', 'Plugin approval', '动态 Cordis 插件等待你批准运行/更新', 'A dynamic Cordis plugin is awaiting your approval to run / update'),
      question: metaText('Agent 提问', 'Agent question', 'Agent 调用提问工具询问你时', 'When the agent asks you via the question tool'),
      planreview: metaText('计划评审', 'Plan review', 'Agent 提交计划等待你批准（退出计划模式）', 'Agent submitted a plan awaiting your approval (left plan mode)'),
      goalblocked: metaText('目标受阻', 'Goal blocked', '长期目标被阻塞，需要你处理', 'A long-term goal is blocked and needs your attention'),
      interrupt: metaText('其他打断', 'Interrupted', '运行被停止 / 出错 / 目标阻塞 / 超出 token 上限', 'Run stopped / error / goal blocked / token limit exceeded'),
      jobfail: metaText('后台任务失败', 'Background job failed', '后台作业（如 shell 后台任务）执行失败', 'A background job (e.g. a shell background task) failed')
    }

    // 设置页分组：主要通知 / 其他通知 / 需要人介入时
    const KIND_GROUPS = [
      { id: 'main', get label() { return T('主要通知', 'Primary notifications') }, kinds: ['complete', 'subcomplete', 'jobdone'] },
      { id: 'other', get label() { return T('其他通知', 'Other notifications') }, kinds: ['jobfail', 'interrupt'] },
      { id: 'human', get label() { return T('需要人介入时', 'Human action needed') }, kinds: ['approval', 'pluginapproval', 'question', 'planreview', 'goalblocked'] }
    ]

    // 事件顺序（与分组一致；批量操作与计数按此遍历）
    const KIND_ORDER = ['complete', 'subcomplete', 'jobdone', 'jobfail', 'interrupt', 'approval', 'pluginapproval', 'question', 'planreview', 'goalblocked']
    // 必须是函数：写在这里的 T(...) 会在模块加载瞬间求值，之后切语言永不更新
    // （真机症状：英文界面里设置页底部仍显示「动态版 v0.5.8」）。
    // 版本号必须与 package.json 的 version 一致：npm run check 会比对（漏改直接 FAIL）
    function versionText() { return T('动态版 v0.6.2', 'Dynamic build v0.6.2') }

    // v0.6.0：每事件多一个「提醒方式」mode（off / beep / notify）与通知等级 level。
    // **默认全部为「关」**：宿主提醒必须先在设置里显式开启、再逐个事件选择。Windows 的
    // 「通知」要借 PowerShell 调系统接口，部分杀毒软件会拦，默认不启用就不会误触。
    const MODE_VALUES = ['off', 'beep', 'notify']
    const LEVEL_VALUES = ['silent', 'normal', 'important']
    const isValidMode = (v) => MODE_VALUES.indexOf(v) >= 0
    const isValidLevel = (v) => LEVEL_VALUES.indexOf(v) >= 0
    // 默认开哪些事件：只开「需要你知道」的六类（同静态版）
    const DEFAULT_ON = ['complete', 'approval', 'question', 'planreview', 'goalblocked', 'jobfail']
    function defaultKind (kind) {
      return {
        enabled: DEFAULT_ON.indexOf(kind) >= 0,
        mode: 'off',
        level: kind === 'jobfail' || kind === 'goalblocked' ? 'important' : 'normal',
        sound: 'default',
        volume: 1,
        customUrl: null,
        customName: null
      }
    }

    const store = {
      master: true,
      webBeep: true,
      hostBeep: false,
      // 网页通知默认关（要授权，且会对每个「宿主没接管」的事件弹）
      notifyEnabled: false,
      dedupe: false,
      muted: [],
      audioLib: {},
      hostSounds: {},
      hostMuted: {},
      platform: null,
      capBeep: null,
      notifyCap: null,
      localDir: null,
      saveError: null,
      kinds: {
        complete: defaultKind('complete'),
        subcomplete: defaultKind('subcomplete'),
        jobdone: defaultKind('jobdone'),
        approval: defaultKind('approval'),
        pluginapproval: defaultKind('pluginapproval'),
        question: defaultKind('question'),
        planreview: defaultKind('planreview'),
        goalblocked: defaultKind('goalblocked'),
        interrupt: defaultKind('interrupt'),
        jobfail: defaultKind('jobfail')
      }
    }

    // v0.4.1：通知能力（浏览器 Notification API 缺失时桌面通知开关禁用）
    store.notifyCap = (typeof Notification !== 'undefined')

    // ---- 设置持久化（Web UI 的 localStorage，按 origin 存储；自定义音频文件过大不入库） ----
    // v0.3.5 存储键改为 dsh-chime-alerts-v1；旧键 dsh-chime-v1 / dsh-sound-alerts-v1 存在时自动迁移一次
    const STORE_KEY = 'dsh-chime-alerts-v1'
    const LEGACY_STORE_KEY = 'dsh-chime-v1'
    const OLD_LEGACY_STORE_KEY = 'dsh-sound-alerts-v1'
    function loadStore() {
      try {
        if (typeof localStorage === 'undefined') return
        let raw = localStorage.getItem(STORE_KEY)
        if (!raw) {
          raw = localStorage.getItem(LEGACY_STORE_KEY)
          if (!raw) raw = localStorage.getItem(OLD_LEGACY_STORE_KEY)
          if (raw) { try { localStorage.setItem(STORE_KEY, raw) } catch (err) {} }
        }
        if (!raw) return
        const saved = JSON.parse(raw)
        if (saved === null || typeof saved !== 'object') return
        if (typeof saved.master === 'boolean') store.master = saved.master
        // v0.3.11：网页响铃独立存浏览器；旧 sysMode 作为一次性迁移源（auto/both→网页开；off→关）
        if (typeof saved.webBeep === 'boolean') store.webBeep = saved.webBeep
        if (typeof saved.dedupe === 'boolean') store.dedupe = saved.dedupe
        else if (saved.sysMode === 'off') store.webBeep = false
        // v0.3.8：旧 sysMode 读取仅作迁移源（宿主 hostBeep）
        if (saved.sysMode === 'auto' || saved.sysMode === 'both' || saved.sysMode === 'off' || saved.sysMode === 'always') store.sysMode = saved.sysMode
        // v0.3.2：旧的独立「宿主常驻蜂鸣」开关并入迁移（always→宿主蜂鸣开）
        if (saved.alwaysBeep === true) store.sysMode = 'always'
        if (typeof saved.notifyEnabled === 'boolean') store.notifyEnabled = saved.notifyEnabled
        if (Array.isArray(saved.muted)) store.muted = saved.muted.filter((s) => typeof s === 'string')
        if (saved.kinds && typeof saved.kinds === 'object') {
          for (const kind of Object.keys(store.kinds)) {
            const k = saved.kinds[kind]
            if (!k || typeof k !== 'object') continue
            if (typeof k.enabled === 'boolean') store.kinds[kind].enabled = k.enabled
            if (typeof k.sound === 'string') store.kinds[kind].sound = k.sound
            if (typeof k.volume === 'number' && isFinite(k.volume)) store.kinds[kind].volume = Math.max(0, Math.min(1, k.volume))
            // v0.6.0：旧设置没有 mode/level —— 用「这个事件是不是静音」推一个初始模式
            if (isValidMode(k.mode)) store.kinds[kind].mode = k.mode
            else if (saved.hostMuted && saved.hostMuted[kind] === true) store.kinds[kind].mode = 'off'
            if (isValidLevel(k.level)) store.kinds[kind].level = k.level
          }
        }
      } catch (err) {}
    }
    function persist() {
      try {
        if (typeof localStorage === 'undefined') return
        const kinds = {}
        for (const kind of Object.keys(store.kinds)) {
          const k = store.kinds[kind]
          kinds[kind] = { enabled: k.enabled, mode: k.mode, level: k.level, sound: k.sound, volume: k.volume }
        }
        // v0.3.11：网页响铃存浏览器；宿主蜂鸣（hostBeep）与自定义音频存宿主本地
        localStorage.setItem(STORE_KEY, JSON.stringify({ master: store.master, webBeep: store.webBeep, notifyEnabled: store.notifyEnabled, dedupe: store.dedupe, muted: store.muted.slice(), kinds }))
      } catch (err) {}
    }
    loadStore()
    // ---- 从宿主加载设置（宿主蜂鸣开关 hostBeep）与音频库；旧 localStorage sysMode 作为一次性迁移 ----
    const migratedSys = store.sysMode
    host.call('sysget').then((res) => {
      try {
        if (res !== null && typeof res === 'object' && typeof res.hostBeep === 'boolean') {
          store.hostBeep = res.hostBeep
        } else {
          // 宿主无记录：旧 sysMode → hostBeep（auto/both/always→开；off→关）一次性迁移
          const map = { auto: false, both: true, always: true, off: false }
          if (migratedSys in map) {
            store.hostBeep = map[migratedSys]
            host.call('sysset', { hostBeep: store.hostBeep }).catch(() => {})
          }
        }
        if (res !== null && typeof res === 'object' && typeof res.dir === 'string') store.localDir = res.dir
        // v0.4.0：宿主平台（决定宿主音选项列表 win32/linux/darwin）
        if (res !== null && typeof res === 'object' && typeof res.platform === 'string') store.platform = res.platform
        // v0.4.1：宿主响铃能力（false 时宿主蜂鸣相关控件禁用变灰）
        if (res !== null && typeof res === 'object' && typeof res.capBeep === 'boolean') store.capBeep = res.capBeep
        // v0.6.0：宿主侧存着每事件模式与通知等级（磁盘是真源，浏览器只是镜像）
        if (res !== null && typeof res === 'object' && typeof res.capNotify === 'boolean') store.capNotify = res.capNotify
        let modesGiven = false
        if (res !== null && typeof res === 'object' && res.eventModes !== null && typeof res.eventModes === 'object') {
          for (const k of Object.keys(store.kinds)) {
            if (isValidMode(res.eventModes[k])) { store.kinds[k].mode = res.eventModes[k]; modesGiven = true }
          }
        }
        if (res !== null && typeof res === 'object' && res.notifyLevels !== null && typeof res.notifyLevels === 'object') {
          for (const k of Object.keys(store.kinds)) {
            if (isValidLevel(res.notifyLevels[k])) store.kinds[k].level = res.notifyLevels[k]
          }
        }
        // 载入后把宿主侧模式校正成「界面所见」：宿主对没有记录的事件有自己的兜底
        // （旧行为 = 响铃），会让界面显示「关」的事件在后台照样响。只在不一致时写一次。
        if (res !== null && typeof res === 'object' && res.hostBeep === true) {
          const want = {}
          let differ = false
          for (const k of Object.keys(store.kinds)) {
            const m = isValidMode(store.kinds[k].mode) ? store.kinds[k].mode : 'off'
            want[k] = m
            if (!res.eventModes || res.eventModes[k] !== m) differ = true
          }
          if (differ) host.call('sysset', { eventModes: want }).catch(() => {})
        }
        // v0.4.2：每事件宿主音独立静音（hostMuted）
        if (res !== null && typeof res === 'object' && res.hostMuted !== null && typeof res.hostMuted === 'object') {
          const hm = {}
          for (const k of Object.keys(store.kinds)) {
            if (res.hostMuted[k] === true) {
              hm[k] = true
              // v0.6.0：宿主侧静音 = 该事件模式为「关」（旧配置迁移）
              if (!isValidMode(res.eventModes ? res.eventModes[k] : undefined)) store.kinds[k].mode = 'off'
            }
          }
          store.hostMuted = hm
        }
        // 0.6.0 之前只有 hostBeep + hostMuted：已开着宿主提醒的老用户按「静音过 → 关，
        // 其余 → 响铃」还原，避免升级后突然全静音；新装用户 hostBeep 是关，不会走到这里。
        if (!modesGiven && res !== null && typeof res === 'object' && res.hostBeep === true) {
          for (const k of Object.keys(store.kinds)) {
            const wasMuted = store.hostMuted[k] === true
            store.kinds[k].mode = wasMuted ? 'off' : 'beep'
            // 旧版的「宿主静音」等于「别提醒我」：连卡片开关一起关掉
            if (wasMuted) store.kinds[k].enabled = false
          }
        }
        // v0.3.20：加载每事件宿主音选择（hostSounds，缺失用默认）
        if (res !== null && typeof res === 'object' && res.hostSounds !== null && typeof res.hostSounds === 'object') {
          const hs = {}
          for (const k of Object.keys(hostSoundDefaults())) {
            if (typeof res.hostSounds[k] === 'string' && res.hostSounds[k] !== '') hs[k] = res.hostSounds[k]
          }
          store.hostSounds = hs
        }
        // 加载音频库（所有事件下拉共享）并恢复已选音频
        host.call('loadall').then((lr) => {
          try {
            if (lr !== null && typeof lr === 'object' && lr.ok === true && Array.isArray(lr.list)) {
              for (const item of lr.list) {
                if (item !== null && typeof item === 'object' && typeof item.id === 'string' && !store.audioLib[item.id]) {
                  store.audioLib[item.id] = { name: typeof item.name === 'string' && item.name ? item.name : 'custom', url: null }
                }
              }
              for (const kind of Object.keys(store.kinds)) {
                const s = store.kinds[kind].sound
                if (typeof s === 'string' && s.indexOf('custom:') === 0) {
                  const id = s.slice(7)
                  if (store.audioLib[id] !== undefined && store.audioLib[id].url === null) loadAudioUrl(id)
                }
              }
              bump()
            }
          } catch (err) {}
        }).catch(() => {})
        bump()
      } catch (err) {}
    }).catch(() => {})

    // ---- 自定义音频本地化（v0.3.8）：经宿主 fs 存磁盘；v0.3.11 改为音频库（所有事件下拉共享） ----
    const objectUrls = []
    function revokeCustomUrls() {
      for (const u of objectUrls) { try { URL.revokeObjectURL(u) } catch (err) {} }
      objectUrls.length = 0
    }
    function base64ToBlobUrl(base64, mime) {
      try {
        const binary = atob(base64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        const blob = new Blob([bytes], { type: mime || 'audio/*' })
        const url = URL.createObjectURL(blob)
        objectUrls.push(url)
        return url
      } catch (err) { return null }
    }
    function loadAudioUrl(id) {
      host.call('loadaudio', { id }).then((res) => {
        try {
          if (res === null || typeof res !== 'object' || res.ok !== true || typeof res.base64 !== 'string') return
          const url = base64ToBlobUrl(res.base64)
          if (url === null) return
          if (!store.audioLib[id]) store.audioLib[id] = { name: 'custom', url: null }
          store.audioLib[id].url = url
          if (typeof res.name === 'string' && res.name) store.audioLib[id].name = res.name
          bump()
        } catch (err) {}
      }).catch(() => {})
    }
    function saveAudioToLib(base64, name) {
      return host.call('saveaudio', { base64, name }).then((res) => {
        if (res !== null && typeof res === 'object' && res.ok === true && typeof res.id === 'string') {
          store.audioLib[res.id] = { name: name || 'custom', url: null }
          store.saveError = null
          return res.id
        }
        store.saveError = T('音频保存到本地失败（' + ((res && res.reason) || 'unknown') + '）', 'Failed to save audio locally (' + ((res && res.reason) || 'unknown') + ')')
        return null
      }).catch(() => {
        store.saveError = T('音频保存到本地失败（no-fs）', 'Failed to save audio locally (no-fs)')
        return null
      })
    }
    ctx.effect(() => () => { revokeCustomUrls() })

    // ---- 工作区映射（sessionId → 工作区标题；用于按工作区静音与行内按钮） ----
    let workspacesSvc = null
    try {
      localeSvc = (typeof ctx.get === 'function') ? ctx.get('locale') : (ctx.locale !== undefined ? ctx.locale : null)
      syncLang()
      // v0.6.1：语言订阅统一交给 bindLocale()（它 800ms 后会再订阅一次），
      // 这里再订一次会让语言切换时 syncLang/bump 各跑两遍（多一次整页重渲染 + 落盘）。
      const ws = ctx.get('workspaces')
      if (ws !== undefined && ws !== null && ws.list !== undefined) workspacesSvc = ws
    } catch (err) {}
    function workspaceItems() {
      try {
        if (workspacesSvc === null) return []
        const snap = workspacesSvc.list.getSnapshot()
        return snap && Array.isArray(snap.items) ? snap.items : []
      } catch (err) { return [] }
    }
    function workspaceLabelOf(item) {
      return item && typeof item.title === 'string' && item.title ? item.title : String(item.workspaceId)
    }
    function labelOfSession(sessionId) {
      if (sessionId === null || sessionId === undefined) return null
      for (const it of workspaceItems()) {
        if (it && Array.isArray(it.sessionIds) && it.sessionIds.indexOf(sessionId) >= 0) return workspaceLabelOf(it)
      }
      return null
    }
    function idOfSession(sessionId) {
      if (sessionId === null || sessionId === undefined) return null
      for (const it of workspaceItems()) {
        if (it && Array.isArray(it.sessionIds) && it.sessionIds.indexOf(sessionId) >= 0) {
          return it && typeof it.workspaceId === 'string' ? it.workspaceId : null
        }
      }
      return null
    }

    // v0.3.6：muted 由工作区标题迁移为 workspaceId（工作区改名/重名不再失效）
    function migrateMutedIds() {
      try {
        const items = workspaceItems()
        if (items.length === 0) return
        let changed = false
        const out = []
        for (const m of store.muted) {
          if (items.some((it) => it.workspaceId === m)) { out.push(m); continue }
          const byTitle = items.find((it) => workspaceLabelOf(it) === m)
          if (byTitle !== undefined && typeof byTitle.workspaceId === 'string') {
            out.push(byTitle.workspaceId)
            changed = true
          }
        }
        if (changed) { store.muted = out; bump() }
      } catch (err) {}
    }
    migrateMutedIds()

    const storeListeners = new Set()
    function bump() { persist(); const list = Array.from(storeListeners); for (const fn of list) fn() }
    function useVersion() {
      const [v, setV] = React.useState(0)
      React.useEffect(() => {
        const fn = () => setV((x) => x + 1)
        storeListeners.add(fn)
        return () => { storeListeners.delete(fn) }
      }, [])
      return v
    }

    // v0.3.19：音量回调（基音 0.55→0.45、泛音 0.26→0.22，消除大音量下的波形叠加杂音），
    // 子任务单独低调（vol 0.6）；每个声音有名字（见 SOUND_OPTIONS）。其余维度保持 v0.3.18。
    const PATTERNS = {
      complete: { notes: [[523.25, 0, 0.1, 'sine', 0.6], [659.25, 0.12, 0.1, 'sine', 0.75], [783.99, 0.26, 0.12, 'triangle', 0.9], [1046.5, 0.42, 0.85, 'sine', 1]] },
      subcomplete: { vol: 0.6, notes: [[783.99, 0, 0.4, 'sine', 1]] },
      jobdone: { vol: 0.5, notes: [[392, 0, 0.12, 'sine', 1], [523.25, 0.14, 0.12, 'sine', 0.8], [783.99, 0.28, 0.5, 'triangle', 0.55]] },
      approval: { notes: [[880, 0, 0.28, 'sine', 0.8], [659.25, 0.34, 0.75, 'triangle', 1]] },
      // v0.4.6：插件授权独立事件——门铃的紧凑变体（两短一长，音色区分「需要授权」）
      pluginapproval: { notes: [[880, 0, 0.16, 'sine', 0.7], [880, 0.2, 0.12, 'sine', 0.6], [659.25, 0.36, 0.6, 'triangle', 1]] },
      question: { notes: [[523.25, 0, 0.16, 'sine', 0.7], [783.99, 0.22, 0.55, 'triangle', 1]] },
      planreview: { notes: [[987.77, 0, 0.12, 'triangle', 0.85], [783.99, 0.14, 0.12, 'sine', 0.7], [523.25, 0.28, 0.5, 'sine', 0.55]] },
      goalblocked: { notes: [[349.23, 0, 0.2, 'triangle', 0.9], [349.23, 0.22, 0.2, 'sine', 0.9], [261.63, 0.44, 0.7, 'sine', 1]] },
      interrupt: { notes: [[880, 0, 0.28, 'sine', 1], [440, 0.32, 0.12, 'triangle', 0.8]] },
      jobfail: { vol: 0.5, notes: [[1046.5, 0, 0.1, 'sine', 1], [698.46, 0.12, 0.1, 'sine', 0.75], [493.88, 0.24, 0.5, 'triangle', 0.5]] }
    }

    let audioCtx = null
    let resumePromise = null
    // v0.6.1：把静态版 0.5.8 的解锁补响逻辑搬过来。旧动态版在非用户手势里
    // new AudioContext() 后同步查 state，suspended 就直接放弃 —— 页面刚打开、
    // 用户还没点过任何东西时「一条都不响」，这正是「有时不响」的主因。
    let pendingPlays = []
    const PENDING_TTL_MS = 15000
    const PENDING_STALE_MS = 120000
    const PENDING_MAX = 8
    let unlockArmed = false
    // 主总线 + 压缩器：并发提示音不再直接叠加到 destination 硬削波
    const MASTER_GAIN = 0.85
    let masterBus = null
    function ensureMasterBus(ac) {
      if (masterBus !== null && masterBus.ctx === ac) return masterBus.input
      let input = null
      try { input = ac.createGain() } catch (err) { input = null }
      if (input === null) return null
      try { if (input.gain) input.gain.value = MASTER_GAIN } catch (err) {}
      let tail = null
      try {
        if (typeof ac.createDynamicsCompressor === 'function') tail = ac.createDynamicsCompressor()
      } catch (err) { tail = null }
      if (tail !== null) {
        try {
          if (tail.threshold) tail.threshold.value = -6
          if (tail.knee) tail.knee.value = 3
          if (tail.ratio) tail.ratio.value = 12
          if (tail.attack) tail.attack.value = 0.003
          if (tail.release) tail.release.value = 0.15
          input.connect(tail)
          tail.connect(ac.destination)
        } catch (err) { tail = null }
      }
      if (tail === null) {
        try { input.connect(ac.destination) } catch (err) {}
      }
      masterBus = { ctx: ac, input }
      return input
    }
    const CHIME_GAP = 0.12
    let nextFreeAt = 0

    async function ensureAudio() {
      try {
        if (audioCtx === null) {
          const AC = window.AudioContext || window.webkitAudioContext
          if (AC === undefined) return null
          audioCtx = new AC()
          if (typeof audioCtx.addEventListener === 'function') {
            audioCtx.addEventListener('statechange', () => { flushPending() })
          }
        }
        if (audioCtx.state === 'running') return audioCtx
        if (audioCtx.state === 'suspended') {
          if (resumePromise === null) {
            resumePromise = Promise.resolve(audioCtx.resume()).catch(() => {}).finally(() => { resumePromise = null })
          }
          await resumePromise
          return audioCtx !== null && audioCtx.state === 'running' ? audioCtx : null
        }
        return null
      } catch (err) {
        return null
      }
    }
    function queuePending(kind, cfg) {
      if (audioCtx === null) return
      for (let i = pendingPlays.length - 1; i >= 0; i--) {
        if (pendingPlays[i].kind === kind) pendingPlays.splice(i, 1)
      }
      pendingPlays.push({ kind, cfg, at: Date.now() })
      while (pendingPlays.length > PENDING_MAX) pendingPlays.shift()
      armUnlock()
    }
    function armUnlock() {
      if (unlockArmed) return
      unlockArmed = true
      try {
        const unlock = () => {
          unlockArmed = false
          try {
            window.removeEventListener('pointerdown', unlock)
            window.removeEventListener('keydown', unlock)
            window.removeEventListener('touchstart', unlock)
          } catch (err) {}
          unlockAudio()
        }
        window.addEventListener('pointerdown', unlock)
        window.addEventListener('keydown', unlock)
        window.addEventListener('touchstart', unlock)
      } catch (err) { unlockArmed = false }
    }
    function unlockAudio() {
      if (audioCtx === null) return
      try {
        if (audioCtx.state === 'running') { flushPending(); return }
        Promise.resolve(audioCtx.resume()).catch(() => {}).then(() => { flushPending() })
      } catch (err) {}
    }
    function flushPending() {
      if (pendingPlays.length === 0) return
      if (audioCtx === null) { pendingPlays.length = 0; return }
      if (audioCtx.state !== 'running') return
      const now = Date.now()
      const batch = pendingPlays
      pendingPlays = []
      const fresh = []
      let newest = null
      for (const q of batch) {
        if (newest === null || q.at > newest.at) newest = q
        if (now - q.at <= PENDING_TTL_MS) fresh.push(q)
      }
      if (fresh.length === 0 && newest !== null && now - newest.at <= PENDING_STALE_MS) fresh.push(newest)
      for (const p of fresh) {
        const pat = resolvePattern(p.kind, p.cfg)
        if (pat === null) continue
        try { scheduleNotes(audioCtx, pat.notes, pat.vol, p.cfg) } catch (err) {}
      }
    }

    function clampVolume(v) { return Math.max(0, Math.min(1, v)) }

    function playCustom(url, volume) {
      return new Promise((resolve) => {
        try {
          const audio = new Audio(url)
          audio.volume = clampVolume(volume)
          const p = audio.play()
          if (p && typeof p.then === 'function') p.then(() => resolve(true), () => resolve(false))
          else resolve(true)
        } catch (err) {
          resolve(false)
        }
      })
    }

    async function playBrowser(kind, cfg) {
      const sound = cfg.sound
      // v0.3.11 音频库：custom:<id> 从库加载（无缓存时按需拉取）
      if (typeof sound === 'string' && sound.indexOf('custom:') === 0) {
        const id = sound.slice(7)
        let url = store.audioLib[id] !== undefined ? store.audioLib[id].url : null
        if (url === null) {
          const res = await host.call('loadaudio', { id }).catch(() => null)
          if (res !== null && typeof res === 'object' && res.ok === true && typeof res.base64 === 'string') {
            url = base64ToBlobUrl(res.base64)
            if (url !== null) {
              if (!store.audioLib[id]) store.audioLib[id] = { name: 'custom', url: null }
              store.audioLib[id].url = url
              if (typeof res.name === 'string' && res.name) store.audioLib[id].name = res.name
            }
          }
        }
        if (url !== null) return playCustom(url, cfg.volume)
      }
      // 自定义音频缺失（旧格式 custom 无 id / 库中已删）：降级为本事件默认音，避免静默降级成系统蜂鸣
      const pat = resolvePattern(kind, cfg)
      if (pat === null) return false
      const ac = await ensureAudio()
      if (ac === null) {
        // v0.6.1：还没解锁（页面加载后用户尚未交互）→ 排队，等手势/statechange 后补响
        queuePending(kind, cfg)
        return false
      }
      scheduleNotes(ac, pat.notes, pat.vol, cfg)
      return true
    }

    // 声音配置 → 音符序列（含悬空的 custom:<id> 回落到该事件类别的默认音）
    function resolvePattern(kind, cfg) {
      const sound = cfg.sound
      const patternKind = (sound === 'default' || sound === 'custom' || (typeof sound === 'string' && sound.indexOf('custom:') === 0)) ? kind : sound
      const spec = PATTERNS[patternKind]
      if (spec === undefined) return null
      return {
        notes: Array.isArray(spec) ? spec : spec.notes,
        vol: Array.isArray(spec) ? 1 : (typeof spec.vol === 'number' ? spec.vol : 1)
      }
    }

    // 同步调度（ac 必须在 running）：主总线 + 错峰，两个提示音不会同刻叠加削波
    function scheduleNotes(ac, pattern, evVol, cfg) {
      const v = clampVolume(cfg.volume)
      const earliest = ac.currentTime + 0.02
      const t0 = nextFreeAt > earliest ? nextFreeAt : earliest
      const bus = ensureMasterBus(ac)
      let span = 0
      // 每个音符 = 基音 + 2 倍频泛音：起音快而轻（12ms），衰减带 0.25s 自然余韵（铃感）。
      for (const item of pattern) {
        const freq = item[0]
        const start = item[1]
        const dur = item[2]
        const wave = item[3]
        const nv = item.length > 4 && typeof item[4] === 'number' ? item[4] : 1
        if (start + dur > span) span = start + dur
        const t = t0 + start
        const gain = ac.createGain()
        gain.gain.setValueAtTime(0.0001, t)
        gain.gain.exponentialRampToValueAtTime(0.45 * v * evVol * nv, t + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25)
        const osc = ac.createOscillator()
        osc.type = wave
        osc.frequency.value = freq
        osc.connect(gain)
        const osc2 = ac.createOscillator()
        osc2.type = 'sine'
        osc2.frequency.value = freq * 2
        const gain2 = ac.createGain()
        gain2.gain.value = 0.22
        osc2.connect(gain2)
        gain2.connect(gain)
        if (bus !== null) gain.connect(bus)
        else gain.connect(ac.destination)
        osc.start(t)
        osc2.start(t)
        osc.stop(t + dur + 0.3)
        osc2.stop(t + dur + 0.3)
      }
      nextFreeAt = t0 + span + CHIME_GAP
    }

    function sysBeep(kind) {
      try { host.call('sysbeep', { kind }).catch(() => {}) } catch (err) {}
    }

    // ---- 桌面通知（浏览器 Notification API；与声音同源触发，同类事件用 tag 合并） ----
    function requestNotifyPermission() {
      try {
        if (typeof Notification === 'undefined') return
        if (Notification.permission === 'default') {
          const p = Notification.requestPermission()
          if (p && typeof p.catch === 'function') p.catch(() => {})
        }
      } catch (err) {}
    }
    function notify(kind, wsLabel, level) {
      try {
        if (typeof Notification === 'undefined') return
        if (Notification.permission !== 'granted') return
        const meta = KIND_META[kind]
        if (meta === undefined) return
        const lv = isValidLevel(level) ? level : 'normal'
        const body = (wsLabel !== null && wsLabel !== undefined ? (T('工作区「', 'Workspace “') + wsLabel + T('」：', '”: ')) : '') + (meta.desc || '')
        const n = new Notification(meta.label + T(' · 声音提醒', ' · Sound alert'), {
          body,
          tag: 'dsh-chime-alerts:' + kind,
          silent: lv === 'silent',
          requireInteraction: lv === 'important'
        })
        try {
          n.onclick = () => { try { window.focus() } catch (err) {}; try { n.close() } catch (err) {} }
        } catch (err) {}
      } catch (err) {}
    }

    // ---- 多 tab 领导锁：同页多个实例（多标签页）时只有 leader 播放，防双响 ----
    // localStorage 里存 token:时间戳；leader 每次 tick 刷新自己的时间戳，
    // 其他 tab 发现时间戳超过 8s 未刷新则接管；自己写的 token 视为仍在任。
    const LEADER_KEY = 'dsh-chime-alerts-leader'
    const LEADER_TOKEN = 'chime-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8)
    function amLeader() {
      try {
        const now = Date.now()
        const raw = localStorage.getItem(LEADER_KEY)
        if (raw === null) {
          localStorage.setItem(LEADER_KEY, LEADER_TOKEN + ':' + now)
          return true
        }
        const colon = raw.indexOf(':')
        const token = colon < 0 ? '' : raw.slice(0, colon)
        const ts = Number(colon < 0 ? raw : raw.slice(colon + 1)) || 0
        if (token === LEADER_TOKEN) {
          localStorage.setItem(LEADER_KEY, LEADER_TOKEN + ':' + now)
          return true
        }
        if (now - ts > 8000) {
          localStorage.setItem(LEADER_KEY, LEADER_TOKEN + ':' + now)
          return true
        }
        return false
      } catch (err) {
        return true
      }
    }

    // 「防双响」只对同一台设备有意义：本机打开页面时浏览器音和宿主音会同时响；
    // 手机 / 另一台电脑打开页面时两边各响一次是对的，不能压。
    // 判定用页面地址：localhost / 127.0.0.1 / [::1] 视为本机；经机器名或局域网 IP
    // 打开的暂按「另一台设备」处理——宁可多响一声，也不漏提醒。
    function onSameDevice() {
      try {
        const h = window.location && typeof window.location.hostname === 'string' ? window.location.hostname.toLowerCase() : ''
        return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'
      } catch (err) { return false }
    }
    function fire(kind, wsLabel) {
      if (!store.master) return
      const cfg = store.kinds[kind]
      if (cfg === undefined || !cfg.enabled) return
      // 三选一管的是**宿主提醒**：宿主开着且该事件选了响铃/通知，宿主会自己响；
      // 浏览器要不要跟着响，取决于「防双响」开关和是不是同一台设备。
      const mode = isValidMode(cfg.mode) ? cfg.mode : 'off'
      let hostWill = store.hostBeep === true && mode !== 'off'
      if (hostWill && mode === 'notify' && store.capNotify === false) hostWill = false
      // v0.6.1：蜂鸣能力也要参与判定 —— 宿主发不出声时别把浏览器那一声压掉
      if (hostWill && mode === 'beep' && store.capBeep === false) hostWill = false
      if (hostWill && store.dedupe === true && onSameDevice()) return
      if (store.webBeep) playBrowser(kind, cfg).catch(() => {})
      if (store.notifyEnabled) notify(kind, wsLabel, cfg.level)
    }

    // 0.6.0 修正：「试听这个网页音」只放这一事件的网页音——与「关/响铃/通知」三选一无关。
    // 0.6.0 误把它接成按模式分发，通知模式的事件点试听会弹一条浏览器通知（而不是出声）；
    // 同时不再受顶部「网页响铃」通道开关限制：试听是音色下拉旁的试音键，和「宿主试听」
    // 一样总是出声，否则通道关着时点试听毫无反应，会被当成又一个 bug。
    function testFire(kind) {
      const cfg = store.kinds[kind]
      if (cfg === undefined) return
      playBrowser(kind, cfg).catch(() => {})
    }
    function hostBeepPreview(kind) {
      try { host.call('sysbeep', { kind }).catch(() => {}) } catch (err) {}
    }
    // v0.6.0：宿主通知试发（「测试」按钮）；同时带上当前等级，测试反映真实配置
    function hostNotifyPreview(kind, level) {
      const lv = isValidLevel(level) ? level : 'normal'
      try { host.call('sysnotify', { kind, level: lv }).catch(() => {}) } catch (err) {}
    }

    let lastSeq = 0
    let myBoot = null
    let inFlight = false

    function tick() {
      if (inFlight) return
      inFlight = true
      const leader = amLeader()
      // v0.3.8：固定监听所有会话（范围控制交给工作区静音按钮）
      Promise.resolve(host.call('pull', { sessionId: null, after: lastSeq }))
        .then((res) => {
          if (res === null || typeof res !== 'object') return
          if (typeof res.boot === 'string' && res.boot !== myBoot) {
            myBoot = res.boot
            lastSeq = 0
          }
          const evs = Array.isArray(res.events) ? res.events : []
          for (const ev of evs) {
            if (typeof ev.seq === 'number' && ev.seq > lastSeq) lastSeq = ev.seq
            if (ev === null || typeof ev !== 'object' || typeof ev.kind !== 'string') continue
            if (typeof ev.at !== 'number' || Date.now() - ev.at > 15000) continue
            const wsId = idOfSession(ev.sessionId)
            if (wsId !== null && store.muted.indexOf(wsId) >= 0) continue
            const wsLabel = labelOfSession(ev.sessionId)
            // 非 leader tab 只推进序号不播放（避免多标签页双响）
            if (leader) fire(ev.kind, wsLabel)
          }
          if (typeof res.seq === 'number' && res.seq > lastSeq) lastSeq = res.seq
        })
        .catch(() => {})
        .finally(() => { inFlight = false })
    }

    ctx.interval(tick, 700)
    ctx.timeout(tick, 800)
    // 工作区标题旁标记的同步（置后：不改动既有 interval 的注册顺序）
    // 覆盖层标记：定时与滚动/尺寸变化时只更新坐标（不插入 React 子树，天然不闪）
    ctx.interval(() => { bindLocale(ctx); syncWorkspaceMarks(); syncNavIcon() }, 800)

    // 侧栏滚动 / 窗口尺寸变化：只重算坐标（覆盖层节点不重建，不会闪）
    const onReflow = () => { try { syncWorkspaceMarks() } catch (err) {} }
    // 鼠标进出工作区行：立刻重算（悬停会改变行内布局）
    let hoverTimer = null
    const onHover = () => {
      if (hoverTimer !== null) return
      hoverTimer = setTimeout(() => { hoverTimer = null; try { syncWorkspaceMarks() } catch (err) {} }, 60)
    }
    try {
      document.addEventListener('mouseover', onHover, true)
      document.addEventListener('mouseout', onHover, true)
    } catch (err) {}
    ctx.effect(() => () => {
      try { document.removeEventListener('mouseover', onHover, true) } catch (err) {}
      try { document.removeEventListener('mouseout', onHover, true) } catch (err) {}
      if (hoverTimer !== null) clearTimeout(hoverTimer)
    })
    try {
      document.addEventListener('scroll', onReflow, true)
      window.addEventListener('resize', onReflow)
    } catch (err) {}
    ctx.effect(() => () => {
      try { document.removeEventListener('scroll', onReflow, true) } catch (err) {}
      try { window.removeEventListener('resize', onReflow) } catch (err) {}
      teardownOverlay()
    })
    ctx.timeout(() => { bindLocale(ctx); syncWorkspaceMarks(); syncNavIcon() }, 1200)

    // v0.3.19：每个声音起了名字（中文/英文），音量整体回调到 0.45 消除杂音
    const SOUND_OPTIONS = [
      { value: 'complete', get label() { return T('凯旋 · 渐强琶音', 'Triumph · crescendo arpeggio') } },
      { value: 'subcomplete', get label() { return T('轻叩 · 单声低语', 'Tap · single soft note') } },
      { value: 'approval', get label() { return T('门铃 · 慢叮咚', 'Doorbell · slow chime') } },
      { value: 'pluginapproval', get label() { return T('门铃 · 短叮咚', 'Doorbell · quick chime') } },
      { value: 'question', get label() { return T('询问 · 上扬双音', 'Ask · rising pair') } },
      { value: 'planreview', get label() { return T('落定 · 下行收束', 'Settled · descending close') } },
      { value: 'goalblocked', get label() { return T('困顿 · 卡住低音', 'Stuck · low repeated tones') } },
      { value: 'interrupt', get label() { return T('惊停 · 突停', 'Abrupt · sudden stop') } },
      { value: 'jobfail', get label() { return T('坠落 · 低调下滑', 'Fall · quiet descent') } },
      { value: 'jobdone', get label() { return T('涟漪 · 低调轻响', 'Ripple · quiet chime') } },
      { value: 'custom', get label() { return T('自定义声音…', 'Custom sound…') } }
    ]
    // v0.3.20：每个事件的默认音名称（下拉「默认」选项显示实际会响的声音名）
    const DEFAULT_SOUND_LABEL = {
      get complete() { return T('凯旋 · 渐强琶音', 'Triumph · crescendo arpeggio') },
      get subcomplete() { return T('轻叩 · 单声低语', 'Tap · single soft note') },
      get jobdone() { return T('涟漪 · 低调轻响', 'Ripple · quiet chime') },
      get approval() { return T('门铃 · 慢叮咚', 'Doorbell · slow chime') },
      get pluginapproval() { return T('门铃 · 短叮咚', 'Doorbell · quick chime') },
      get question() { return T('询问 · 上扬双音', 'Ask · rising pair') },
      get planreview() { return T('落定 · 下行收束', 'Settled · descending close') },
      get goalblocked() { return T('困顿 · 卡住低音', 'Stuck · low repeated tones') },
      get interrupt() { return T('惊停 · 突停', 'Abrupt · sudden stop') },
      get jobfail() { return T('坠落 · 低调下滑', 'Fall · quiet descent') }
    }
    // v0.3.20：宿主音每事件可配置——系统 wav 列表（与宿主 DEFAULT_WAV 一致）+ 可选音色
    // v0.4.0：宿主音默认值与选项按平台——win32 系统 wav / linux freedesktop 主题音 / darwin 系统音
    const DEFAULT_HOST_SOUND_BY_PLATFORM = {
      win32: {
        complete: 'Windows Notify System Generic.wav',
        subcomplete: 'ding.wav',
        jobdone: 'Windows Notify System Generic.wav',
        approval: 'Windows User Account Control.wav',
        pluginapproval: 'Windows User Account Control.wav',
        question: 'Windows Ding.wav',
        planreview: 'Windows Default.wav',
        goalblocked: 'Windows Exclamation.wav',
        interrupt: 'Windows Notify Email.wav',
        jobfail: 'Windows Error.wav'
      },
      linux: {
        complete: 'complete',
        subcomplete: 'message',
        jobdone: 'message',
        approval: 'dialog-warning',
        pluginapproval: 'dialog-warning',
        question: 'dialog-question',
        planreview: 'dialog-information',
        goalblocked: 'dialog-warning',
        interrupt: 'dialog-warning',
        jobfail: 'dialog-error'
      },
      darwin: {
        complete: 'Glass.aiff',
        subcomplete: 'Pop.aiff',
        jobdone: 'Pop.aiff',
        approval: 'Ping.aiff',
        pluginapproval: 'Ping.aiff',
        question: 'Tink.aiff',
        planreview: 'Sosumi.aiff',
        goalblocked: 'Basso.aiff',
        interrupt: 'Blow.aiff',
        jobfail: 'Sosumi.aiff'
      }
    }
    function hostSoundDefaults() {
      return DEFAULT_HOST_SOUND_BY_PLATFORM[store.platform] || DEFAULT_HOST_SOUND_BY_PLATFORM.win32
    }
    const HOST_SOUND_OPTIONS = [
      { value: 'chimes.wav', get label() { return T('钟琴 chimes', 'Chimes') } },
      { value: 'ding.wav', get label() { return T('叮 ding', 'Ding') } },
      { value: 'Windows Ding.wav', get label() { return T('Windows 叮', 'Windows Ding') } },
      { value: 'Windows Default.wav', get label() { return T('Windows 默认', 'Windows Default') } },
      { value: 'Windows Notify System Generic.wav', get label() { return T('系统通知', 'System Notify') } },
      { value: 'Windows Notify Email.wav', get label() { return T('邮件通知', 'Email Notify') } },
      { value: 'Windows Notify Calendar.wav', get label() { return T('日历通知', 'Calendar Notify') } },
      { value: 'Windows Foreground.wav', get label() { return T('前台提示', 'Foreground') } },
      { value: 'Windows Background.wav', get label() { return T('后台提示', 'Background') } },
      { value: 'Windows Exclamation.wav', get label() { return T('惊叹', 'Exclamation') } },
      { value: 'Windows Error.wav', get label() { return T('错误', 'Error') } },
      { value: 'Windows Critical Stop.wav', get label() { return T('严重停止', 'Critical Stop') } },
      { value: 'Windows User Account Control.wav', get label() { return T('UAC 授权', 'UAC') } },
      { value: 'Windows Hardware Insert.wav', get label() { return T('硬件接入', 'Hardware Insert') } },
      { value: 'Windows Hardware Remove.wav', get label() { return T('硬件移除', 'Hardware Remove') } },
      { value: 'Windows Logon Sound.wav', get label() { return T('登录', 'Logon') } },
      { value: 'Windows Logoff Sound.wav', get label() { return T('注销', 'Logoff') } },
      { value: 'Windows Recycle.wav', get label() { return T('回收站', 'Recycle') } },
      { value: 'Windows Ringout.wav', get label() { return T('拨出', 'Ringout') } }
    ]
    // freedesktop 声音主题 id（canberra-gtk-play --id=… / /usr/share/sounds/freedesktop/stereo/<id>.oga）
    const HOST_SOUND_OPTIONS_LINUX = [
      { value: 'complete', get label() { return T('完成 Complete', 'Complete') } },
      { value: 'message', get label() { return T('消息 Message', 'Message') } },
      { value: 'bell', get label() { return T('铃 Bell', 'Bell') } },
      { value: 'dialog-information', get label() { return T('信息 Information', 'Information') } },
      { value: 'dialog-question', get label() { return T('询问 Question', 'Question') } },
      { value: 'dialog-warning', get label() { return T('警告 Warning', 'Warning') } },
      { value: 'dialog-error', get label() { return T('错误 Error', 'Error') } },
      { value: 'service-login', get label() { return T('登录 Login', 'Login') } }
    ]
    // macOS 系统音（/System/Library/Sounds/*.aiff）
    const HOST_SOUND_OPTIONS_MAC = [
      { value: 'Glass.aiff', get label() { return T('玻璃 Glass', 'Glass') } },
      { value: 'Ping.aiff', get label() { return T('Ping', 'Ping') } },
      { value: 'Pop.aiff', get label() { return T('Pop', 'Pop') } },
      { value: 'Tink.aiff', get label() { return T('Tink', 'Tink') } },
      { value: 'Sosumi.aiff', get label() { return T('Sosumi', 'Sosumi') } },
      { value: 'Hero.aiff', get label() { return T('Hero', 'Hero') } },
      { value: 'Purr.aiff', get label() { return T('Purr', 'Purr') } },
      { value: 'Basso.aiff', get label() { return T('Basso', 'Basso') } },
      { value: 'Blow.aiff', get label() { return T('Blow', 'Blow') } },
      { value: 'Frog.aiff', get label() { return T('Frog', 'Frog') } },
      { value: 'Submarine.aiff', get label() { return T('Submarine', 'Submarine') } }
    ]
    function hostSoundOptions() {
      if (store.platform === 'linux') return HOST_SOUND_OPTIONS_LINUX
      if (store.platform === 'darwin') return HOST_SOUND_OPTIONS_MAC
      return HOST_SOUND_OPTIONS
    }
    // v0.3.11 音频库：内置选项 + 所有已导入音频（每个下拉都可见可选）；
    // v0.3.20：「默认」选项显示该事件默认声音的名称
    function soundOptionList(kind) {
      const list = [{ value: 'default', label: (DEFAULT_SOUND_LABEL[kind] !== undefined ? DEFAULT_SOUND_LABEL[kind] : T('默认', 'Default')) }]
      for (const o of SOUND_OPTIONS) list.push(o)
      for (const id of Object.keys(store.audioLib)) {
        list.push({ value: 'custom:' + id, label: T('自定义声音 · ', 'Custom sound · ') + store.audioLib[id].name })
      }
      return list
    }

    /* ---------------- 设置页（V3：折叠分组 + 事件卡片 + 双主题 token） ---------------- */
    const UI = { closed: {}, diagOpen: false, confirmHost: false }

    /* ---- 悬浮提示（自绘；与静态版一致） ---- */
    const TIP = { node: null, timer: null }
    function tipNode() {
      if (TIP.node !== null) return TIP.node
      try {
        const d = document.createElement('div')
        d.className = 'snd-tip'
        document.body.appendChild(d)
        TIP.node = d
      } catch (err) { TIP.node = null }
      return TIP.node
    }
    function hideTip() {
      if (TIP.timer !== null) { try { clearTimeout(TIP.timer) } catch (e) {} TIP.timer = null }
      if (TIP.node !== null) TIP.node.classList.remove('on')
    }
    function showTip(anchor, text) {
      const n = tipNode()
      if (n === null || !anchor || typeof anchor.getBoundingClientRect !== 'function') return
      n.textContent = text
      n.classList.remove('on')
      const r = anchor.getBoundingClientRect()
      n.style.left = '0px'
      n.style.top = '0px'
      const w = n.offsetWidth
      const h = n.offsetHeight
      let left = r.left + r.width / 2 - w / 2
      const maxLeft = (window.innerWidth || 1024) - w - 6
      if (left > maxLeft) left = maxLeft
      if (left < 6) left = 6
      let top = r.top - h - 7
      if (top < 6) top = r.bottom + 7
      n.style.left = left + 'px'
      n.style.top = top + 'px'
      requestAnimationFrame(() => { if (TIP.node !== null) TIP.node.classList.add('on') })
    }
    function scheduleTip(anchor, text) {
      if (TIP.timer !== null) { try { clearTimeout(TIP.timer) } catch (e) {} }
      TIP.timer = setTimeout(() => { TIP.timer = null; showTip(anchor, text) }, 180)
    }
    function tipProps(text) {
      return {
        onMouseEnter: (e) => scheduleTip(e.currentTarget, text),
        onMouseLeave: hideTip,
        onFocus: (e) => showTip(e.currentTarget, text),
        onBlur: hideTip
      }
    }

    /* ---- 图标 ---- */
    const BELL_PATH = 'M12 3a6 6 0 0 0-6 6v4l-2 3v1h16v-1l-2-3V9a6 6 0 0 0-6-6zm0 17.5a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 20.5z'
    const SLASH_PATH = 'M4.5 4.5l15 15'
    const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
    // v0.6.0：「通知」详情行的测试按钮（发一条宿主 toast）
    const ICON_SEND = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 12l16-8-6 16-2-6-8-2z"/></svg>'
    const ICON_BELL = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + BELL_PATH + '"/></svg>'
    const ICON_BELL_OFF = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + BELL_PATH + '"/>' +
      '<path d="' + SLASH_PATH + '" stroke="var(--dsw-alias-bg-base,#151517)" stroke-width="5" stroke-linecap="round" fill="none"/>' +
      '<path d="' + SLASH_PATH + '" stroke="var(--dsw-alias-bg-base,#151517)" stroke-width="5" stroke-linecap="round" fill="none"/>' +
         '<path d="' + SLASH_PATH + '" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>'

    /* ---- 设置导航图标（v0.6.2）----
     * DSH 的 settings.section.icon 槽：外壳在 navCell 里渲染
     * `span.navIcon > renderSlot('settings.section.icon', {size:16, active}, {only:id})`，
     * 没注册就回退它自己的齿轮。描边铃铛用 currentColor，深浅主题都跟着走。 */
    const NAV_ICON_ATTR = 'data-chime-nav-icon'
    function NavBellIcon(props) {
      const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 16
      const common = {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true'
      }
      common[NAV_ICON_ATTR] = '1'
      return React.createElement('svg', common,
        React.createElement('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
        React.createElement('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }))
    }

    function switchButton(checked, onToggle, disabled) {
      const dis = disabled === true
      return React.createElement('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked,
        'aria-disabled': dis ? 'true' : undefined,
        disabled: dis ? true : undefined,
        className: 'snd-switch' + (checked ? ' on' : '') + (dis ? ' dis' : ''),
        onClick: dis ? undefined : onToggle
      }, React.createElement('span', { className: 'snd-knob', style: { borderRadius: '50%' } }))
    }

    function iconButton(icon, label, onClick, extraClass, disabled) {
      const dis = disabled === true
      const props = {
        type: 'button',
        className: 'snd-ib' + (extraClass ? ' ' + extraClass : ''),
        disabled: dis ? true : undefined,
        onClick: dis ? undefined : (e) => { hideTip(); if (typeof onClick === 'function') onClick(e) },
        dangerouslySetInnerHTML: { __html: icon }
      }
      Object.assign(props, tipProps(label))
      return React.createElement('button', props)
    }

    /* ---- 自绘下拉（v0.6.2）：DSH 的 chip + 菜单 ----
     * 可见控件是 chip（无边框、hover 浮底色、右侧 chevron）加一枚 fixed 定位的
     * 菜单；原生 <select> 仍留在 DOM 里但不可见、不可聚焦，只作为值载体，好让
     * 既有表单语义与测试继续按 select 的 onChange 驱动。 */
    const ICON_CHEVRON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke-width="1"><path d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6" stroke="currentColor"></path></svg>'
    const ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke-width="1"><path d="M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4" stroke="currentColor"></path></svg>'

    /** 菜单位置：最宽 360px、右边界对齐触发键，下方放不下且上方更宽时翻上去。 */
    function selectMenuBox(trigger, viewport, count) {
      const full = Math.min(360, Math.max(140, viewport.width - 24))
      const wanted = Math.max(Math.min(trigger.width, full), Math.min(220, full))
      const width = Math.min(wanted, full)
      const estimate = Math.min(count * 34 + 8, 300)
      const below = viewport.height - trigger.bottom - 8
      const above = trigger.top - 8
      const flip = below < Math.min(estimate, 160) && above > below
      const left = Math.max(8, Math.min(trigger.right - width, viewport.width - width - 8))
      return flip
        ? { width: width, left: left, bottom: viewport.height - trigger.top + 4, maxHeight: Math.max(120, Math.min(estimate, above)) }
        : { width: width, left: left, top: trigger.bottom + 4, maxHeight: Math.max(120, Math.min(estimate, below)) }
    }

    /** 下一个可选中的项：跳过禁用、首尾回绕；全禁用返回 -1。 */
    function selectStep(options, from, delta) {
      const total = options.length
      if (total === 0) return -1
      let index = from
      for (let step = 0; step < total; step += 1) {
        index = ((index + delta) % total + total) % total
        if (!options[index].disabled) return index
      }
      return -1
    }

    function DrawnSelect(props) {
      const value = props.value
      const disabled = props.disabled === true
      const onChange = typeof props.onChange === 'function' ? props.onChange : null
      const options = (Array.isArray(props.options) ? props.options : []).filter((o) => o && o.value !== undefined)
      const [open, setOpen] = React.useState(false)
      const [active, setActive] = React.useState(-1)
      const [box, setBox] = React.useState(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const listId = React.useRef('snd-list-' + Math.random().toString(36).slice(2, 8))
      const current = options.find((o) => o.value === value) || null

      const close = () => { setOpen(false); setActive(-1) }

      const openMenu = () => {
        if (disabled || !triggerRef.current) return
        try {
          setBox(selectMenuBox(triggerRef.current.getBoundingClientRect(),
            { width: window.innerWidth, height: window.innerHeight }, options.length))
        } catch (err) { setBox(null) }
        const at = options.findIndex((o) => o.value === value)
        setOpen(true)
        setActive(at >= 0 && !options[at].disabled ? at : selectStep(options, at >= 0 ? at : -1, 1))
      }

      const pick = (index) => {
        const option = options[index]
        if (!option || option.disabled) return
        close()
        try { if (triggerRef.current) triggerRef.current.focus() } catch (err) {}
        if (onChange && option.value !== value) onChange(option.value)
      }

      React.useEffect(() => {
        if (!open) return
        const onDown = (event) => {
          const menu = menuRef.current
          const trigger = triggerRef.current
          if (menu && menu.contains(event.target)) return
          if (trigger && trigger.contains(event.target)) return
          close()
        }
        const onScroll = (event) => {
          const menu = menuRef.current
          if (menu && menu.contains(event.target)) return
          close()
        }
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          close()
          try { if (triggerRef.current) triggerRef.current.focus() } catch (err) {}
        }
        const onResize = () => {
          const node = triggerRef.current
          if (!node) return
          try {
            setBox(selectMenuBox(node.getBoundingClientRect(),
              { width: window.innerWidth, height: window.innerHeight }, options.length))
          } catch (err) {}
        }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('scroll', onScroll, true)
        document.addEventListener('keydown', onKey, true)
        window.addEventListener('resize', onResize)
        return () => {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('scroll', onScroll, true)
          document.removeEventListener('keydown', onKey, true)
          window.removeEventListener('resize', onResize)
        }
      }, [open, options.length])

      React.useEffect(() => { if (disabled && open) close() }, [disabled, open])

      const onKeyDown = (event) => {
        if (disabled) return
        const key = event.key
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          event.preventDefault()
          if (!open) { openMenu(); return }
          const delta = key === 'ArrowDown' ? 1 : -1
          setActive(selectStep(options, active >= 0 ? active : (delta > 0 ? -1 : 0), delta))
        } else if (key === 'Home' || key === 'End') {
          if (!open) return
          event.preventDefault()
          setActive(selectStep(options, key === 'Home' ? 0 : -1, key === 'Home' ? 1 : -1))
        } else if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
          event.preventDefault()
          if (open) pick(active)
          else openMenu()
        } else if (key === 'Escape' && open) {
          event.preventDefault()
          close()
        } else if (key === 'Tab' && open) {
          close()
        }
      }

      return React.createElement('div', { className: 'snd-select-wrap' },
        React.createElement('select', {
          className: 'snd-select-native' + (props.nativeClass ? ' ' + props.nativeClass : ''),
          'aria-hidden': 'true',
          tabIndex: -1,
          value: value === undefined || value === null ? '' : value,
          disabled: disabled ? true : undefined,
          onChange: (event) => { if (onChange) onChange(event.target.value) }
        }, options.map((o) => React.createElement('option', { key: o.value, value: o.value, disabled: o.disabled ? true : undefined }, o.label))),
        React.createElement('button', {
          ref: triggerRef,
          type: 'button',
          className: 'snd-select',
          role: 'combobox',
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': open ? listId.current : undefined,
          'aria-activedescendant': open && active >= 0 ? listId.current + '-' + active : undefined,
          'aria-label': props.ariaLabel,
          disabled: disabled ? true : undefined,
          onClick: () => { if (open) close(); else openMenu() },
          onKeyDown: onKeyDown
        },
          React.createElement('span', { className: 'snd-select-label' }, current ? String(current.label) : ''),
          React.createElement('span', {
            className: 'snd-select-chev',
            'aria-hidden': 'true',
            dangerouslySetInnerHTML: { __html: ICON_CHEVRON }
          })),
        open && box ? React.createElement('div', {
          ref: menuRef,
          id: listId.current,
          role: 'listbox',
          className: 'snd-menu',
          'aria-label': props.ariaLabel,
          style: {
            width: box.width + 'px',
            left: box.left + 'px',
            top: box.top === undefined ? undefined : box.top + 'px',
            bottom: box.bottom === undefined ? undefined : box.bottom + 'px',
            maxHeight: box.maxHeight + 'px'
          }
        }, options.map((o, index) => React.createElement('div', {
          key: o.value + ':' + index,
          id: listId.current + '-' + index,
          role: 'option',
          'data-index': index,
          'aria-selected': o.value === value ? 'true' : 'false',
          'aria-disabled': o.disabled ? 'true' : undefined,
          'data-active': index === active ? 'true' : undefined,
          className: 'snd-opt',
          onMouseEnter: () => { if (!o.disabled) setActive(index) },
          onClick: () => pick(index)
        },
          React.createElement('span', { className: 'snd-opt-label' }, String(o.label)),
          React.createElement('span', {
            className: 'snd-opt-check',
            'aria-hidden': 'true',
            dangerouslySetInnerHTML: { __html: ICON_CHECK }
          })))) : null)
    }

    function SettingsPage() {
      useVersion()
      const fileRefs = React.useRef({})
      const pendingPick = React.useRef({})

      // 自定义声音经「声音」下拉的「自定义声音…」项上传；取消时 focus 事件把下拉复位。
      React.useEffect(() => {
        const onFocus = () => {
          let need = false
          for (const kind of Object.keys(pendingPick.current)) {
            if (pendingPick.current[kind]) {
              pendingPick.current[kind] = false
              need = true
              const k = store.kinds[kind]
              if (k !== undefined && k.customUrl) k.sound = 'custom'
            }
          }
          if (need) bump()
        }
        try { window.addEventListener('focus', onFocus) } catch (err) {}
        return () => {
          try { window.removeEventListener('focus', onFocus) } catch (err) {}
          hideTip()
        }
      }, [])

      function openUpload(kind) {
        const el = fileRefs.current[kind]
        if (!el) return
        pendingPick.current[kind] = true
        try { el.click() } catch (err) {}
      }

      function onFilePicked(kind, e) {
        pendingPick.current[kind] = false
        const file = e.target && e.target.files && e.target.files[0]
        if (e.target) e.target.value = ''
        if (!file) return
        if (file.size > 5 * 1024 * 1024) return
        const reader = new FileReader()
        reader.onload = () => {
          try {
            const dataUrl = reader.result
            if (typeof dataUrl !== 'string') return
            const comma = dataUrl.indexOf(',')
            const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
            saveAudioToLib(b64, file.name).then((id) => {
              if (id !== null) { store.kinds[kind].sound = 'custom:' + id; bump() }
            })
          } catch (err) {}
        }
        reader.readAsDataURL(file)
      }

      function enabledCount() {
        let n = 0
        for (const kind of KIND_ORDER) {
          const c = store.kinds[kind]
          if (c.enabled) n += 1
        }
        return n
      }

      function setAll(v) {
        for (const kind of KIND_ORDER) store.kinds[kind].enabled = v
        bump()
      }

      function resetDefaults() {
        for (const kind of KIND_ORDER) store.kinds[kind] = defaultKind(kind)
        store.master = true
        store.webBeep = true
        store.notifyEnabled = false
        UI.closed = {}
        UI.confirmHost = false
        bump()
        // v0.6.1：复位同步到宿主（旧代码只改内存，宿主盘上仍是旧模式 → 界面全关却照样响）
        const modes = {}
        for (const kind of KIND_ORDER) modes[kind] = 'off'
        try { host.call('sysset', { eventModes: modes }).catch(() => {}) } catch (err) {}
      }

      // 开启宿主提醒：先弹窗说明（默认全关 + Windows 会调 PowerShell / 可能被杀软拦），
      // 确认后一次性把 10 个事件的三选一写进宿主，避免宿主侧按旧默认值偷偷响。
      function enableHostAlert() {
        UI.confirmHost = false
        store.hostBeep = true
        bump()
        const modes = {}
        for (const kind of KIND_ORDER) {
          const cfg = store.kinds[kind]
          modes[kind] = isValidMode(cfg.mode) ? cfg.mode : 'off'
        }
        host.call('sysset', { hostBeep: true, eventModes: modes }).catch(() => {})
        persist()
      }

      function hostModal() {
        return React.createElement('div', { className: 'snd-modal' },
          React.createElement('div', { className: 'snd-modal-card' },
            React.createElement('div', { className: 'snd-modal-title' }, T('开启宿主提醒？', 'Enable host alerts?')),
            React.createElement('div', { className: 'snd-modal-body' },
              React.createElement('div', null, T('每个事件默认「关」（只影响宿主；浏览器声音照旧），开启后还需要逐个选择「响铃」或「通知」。',
                'Every event starts at Off (host only; browser sound is unaffected); pick Beep or Notify afterwards.')),
              React.createElement('div', null, T('「通知」需要调用系统通知接口，可能被安全软件拦截。如您信任本插件，请在安全软件提示时允许放行一次。',
                'Notify goes through the OS notification interface and may be blocked by security software. Allow it once if you trust this plugin.')),
              React.createElement('div', null, T('不想放行的话，可以只用「响铃」——它只播放声音，不经过系统通知。',
                'If you would rather not, use Beep only: it just plays a sound and never touches system notifications.'))),
            React.createElement('div', { className: 'snd-modal-acts' },
              React.createElement('button', {
                type: 'button',
                className: 'snd-btn',
                onClick: () => { UI.confirmHost = false; bump() }
              }, T('取消', 'Cancel')),
              React.createElement('button', {
                type: 'button',
                className: 'snd-btn snd-btn-accent',
                'data-act': 'host-enable',
                onClick: enableHostAlert
              }, T('开启', 'Enable')))))
      }

      function chip(key, label, on, onClick, disabled) {
        const dis = disabled === true
        return React.createElement('button', {
          type: 'button',
          className: 'snd-chip' + (on ? ' on' : '') + (dis ? ' dis' : ''),
          'data-chip': key,
          disabled: dis ? true : undefined,
          onClick: dis ? undefined : onClick
        },
          React.createElement('span', { className: 'snd-chip-dot' }),
          React.createElement('span', null, label),
          React.createElement('span', { className: 'snd-chip-state' }, on ? T('开', 'On') : T('关', 'Off')))
      }

      // 设置页一行：左边标签、右边控件（v0.6.0 行式布局）
      function line (label, ctl) {
        return React.createElement('div', { className: 'snd-line' },
          React.createElement('span', { className: 'snd-lbl' }, label),
          React.createElement('span', { className: 'snd-ctl' }, ctl))
      }

      function hostRow (kind) {
        if (!store.hostBeep) return null
        const cfg = store.kinds[kind]
        const hostDisabled = store.capBeep === false
        const notifyDisabled = store.capNotify === false
        const mode = isValidMode(cfg.mode) ? cfg.mode : 'off'
        const seg = React.createElement('div', { className: 'snd-seg' },
          [['off', T('关', 'Off')], ['beep', T('响铃', 'Beep')], ['notify', T('通知', 'Notify')]].map((pair) =>
            React.createElement('button', {
              key: pair[0],
              type: 'button',
              className: 'snd-seg-btn' + (mode === pair[0] ? ' on' : ''),
              disabled: hostDisabled ? true : undefined,
              onClick: hostDisabled ? undefined : () => {
                // 0.6.0 修正：浏览器通知授权在这里申请（此前误挂在「试听」按钮上）
                if (pair[0] === 'notify') requestNotifyPermission()
                cfg.mode = pair[0]
                bump()
                const modes = {}
                modes[kind] = pair[0]
                host.call('sysset', { eventModes: modes }).catch(() => {})
              }
            }, pair[1])))
        let detail = null
        if (mode === 'beep') {
          detail = line(T('宿主音', 'Host sound'), [
            React.createElement(DrawnSelect, {
              key: 'sel',
              value: store.hostSounds[kind] || hostSoundDefaults()[kind],
              disabled: hostDisabled,
              ariaLabel: T('宿主音', 'Host sound'),
              nativeClass: 'snd-host-select',
              options: hostSoundOptions(),
              onChange: (next) => {
                store.hostSounds[kind] = next
                bump()
                host.call('sysset', { hostSounds: store.hostSounds }).catch(() => {})
              }
            }),
            iconButton(ICON_PLAY, T('试听这个宿主音', 'Preview this host sound'),
              () => hostBeepPreview(kind), 'play snd-hostpreview', hostDisabled)
          ])
        } else if (mode === 'notify') {
          detail = line(T('通知等级', 'Level'), [
            React.createElement(DrawnSelect, {
              key: 'sel',
              value: isValidLevel(cfg.level) ? cfg.level : 'normal',
              disabled: notifyDisabled,
              ariaLabel: T('通知等级', 'Level'),
              options: [
                { value: 'silent', label: T('静默', 'Silent') },
                { value: 'normal', label: T('普通', 'Normal') },
                { value: 'important', label: T('重要', 'Important') }
              ],
              onChange: (next) => {
                cfg.level = next
                bump()
                const levels = {}
                levels[kind] = next
                host.call('sysset', { notifyLevels: levels }).catch(() => {})
              }
            }),
            iconButton(ICON_SEND, T('发一条测试通知', 'Send a test notification'),
              () => hostNotifyPreview(kind, cfg.level), 'play snd-hostnotify', notifyDisabled)
          ])
          // Windows 专属：toast 要借 PowerShell 调 WinRT，杀软（如火绒）可能拦。
          if (store.platform === 'win32') {
            detail = React.createElement('div', { className: 'snd-detail' },
              detail,
              React.createElement('div', { className: 'snd-hint' },
                T('系统通知可能被安全软件拦截；如您信任本插件，请在提示时允许放行一次。',
                  'Security software may block system notifications; allow it once if you trust this plugin.')))
          }
        }
        return React.createElement('div', { className: 'snd-hostwrap' },
          line(T('宿主提醒', 'Host alert'), seg),
          detail)
      }

      function card(kind) {
        const cfg = store.kinds[kind]
        const meta = KIND_META[kind]
        return React.createElement('div', { key: kind, className: 'snd-row' + (cfg.enabled ? '' : ' off') },
          React.createElement('div', { className: 'snd-row-hd' },
            React.createElement('span', { className: 'snd-row-name' }, meta.label),
            cfg.enabled ? null : React.createElement('span', { className: 'snd-badge' }, T('静音', 'Muted')),
            React.createElement('span', { className: 'snd-grow' }),
            switchButton(cfg.enabled, () => { cfg.enabled = !cfg.enabled; bump() })),
          React.createElement('div', { className: 'snd-desc' }, meta.desc),
          line(T('网页音', 'Browser sound'), [
            React.createElement(DrawnSelect, {
              key: 'sel',
              value: cfg.sound,
              ariaLabel: T('网页音', 'Browser sound'),
              options: soundOptionList(kind).map((o) => ({
                value: o.value,
                label: o.value === 'custom' ? T('自定义声音…', 'Custom sound…') : o.label
              })),
              onChange: (next) => {
                if (next === 'custom') { openUpload(kind); return }
                cfg.sound = next
                bump()
              }
            }),
            iconButton(ICON_PLAY, T('试听这个网页音', 'Preview this browser sound'), () => testFire(kind), 'play')
          ]),
          // 音量常驻可见（与静态版一致：折叠隐藏会让人以为功能消失）
          line(T('音量', 'Volume'), React.createElement('div', { className: 'snd-vol' },
            React.createElement('input', {
              type: 'range',
              min: 0,
              max: 100,
              step: 5,
              value: Math.round(cfg.volume * 100),
              onChange: (e) => { cfg.volume = Number(e.target.value) / 100; bump() }
            }),
            React.createElement('span', { className: 'snd-vol-val' }, Math.round(cfg.volume * 100) + '%'))),
          hostRow(kind),
          React.createElement('input', {
            ref: (el) => { fileRefs.current[kind] = el },
            type: 'file',
            accept: 'audio/*',
            style: { display: 'none' },
            onChange: (e) => onFilePicked(kind, e)
          }))
      }

      function group(g) {
        const closed = UI.closed[g.id] === true
        let on = 0
        for (const kind of g.kinds) if (store.kinds[kind].enabled) on += 1
        const hd = React.createElement('div', {
          className: 'snd-grp-hd',
          onClick: () => { UI.closed[g.id] = !closed; bump() }
        },
          React.createElement('span', { className: 'snd-grp-caret' }, '▾'),
          React.createElement('span', { className: 'snd-grp-name' }, g.label),
          React.createElement('span', { className: 'snd-grp-count' }, on + '/' + g.kinds.length),
          React.createElement('span', { className: 'snd-grow' }),
          React.createElement('button', {
            type: 'button',
            className: 'snd-btn snd-btn-mini',
            onClick: (e) => {
              e.stopPropagation()
              for (const kind of g.kinds) store.kinds[kind].enabled = true
              bump()
            }
          }, T('本组全开', 'All on')),
          React.createElement('button', {
            type: 'button',
            className: 'snd-btn snd-btn-mini',
            onClick: (e) => {
              e.stopPropagation()
              for (const kind of g.kinds) store.kinds[kind].enabled = false
              bump()
            }
          }, T('本组全关', 'All off')),
          React.createElement('button', {
            type: 'button',
            className: 'snd-btn snd-btn-mini',
            onClick: (e) => { e.stopPropagation(); UI.closed[g.id] = !closed; bump() }
          }, closed ? T('展开', 'Expand') : T('收起', 'Collapse')))
        const body = closed ? null : React.createElement('div', { className: 'snd-grid' }, g.kinds.map((kind) => card(kind)))
        return React.createElement('div', { key: g.id, className: 'snd-grp' + (closed ? ' closed' : '') }, hd, body)
      }

      function diagnostics() {
        const open = UI.diagOpen === true
        const hd = React.createElement('div', {
          className: 'snd-diag-hd',
          onClick: () => { UI.diagOpen = !open; bump() }
        },
          React.createElement('span', { className: 'snd-grp-caret' }, '▾'),
          React.createElement('span', null, T('诊断信息', 'Diagnostics')))
        if (!open) return React.createElement('div', { className: 'snd-diag closed' }, hd)
        const rows = [
          [T('语言', 'Language'), (localeBound ? T('已绑定', 'bound') : T('未绑定', 'unbound')) + ' · ' + (localeSvc !== null && typeof localeSvc.getLocale === 'function' ? String((localeSvc.getLocale() || {}).active) : '?') + ' · ' + LANG],
          [T('动态版', 'Dynamic build'), versionText()],
          [T('宿主能力', 'Host capability'), store.capBeep === false ? T('不可蜂鸣', 'beep unavailable') : T('可蜂鸣', 'beep available')],
          [T('通知权限', 'Notification permission'), store.notifyCap === false ? T('不可用', 'unavailable') : T('可用', 'available')],
          [T('存储位置', 'Storage'), store.localDir === null ? T('未知', 'unknown') : String(store.localDir)],
          [T('工作区静音标记', 'Workspace marks'), WS_MARK_STATS.rows + T(' 行 / ', ' rows / ') + WS_MARK_STATS.matched + T(' 匹配 / ', ' matched / ') + WS_MARK_STATS.shown + T(' 显示', ' shown')]
        ]
        return React.createElement('div', { className: 'snd-diag' }, hd,
          React.createElement('div', { className: 'snd-diag-bd' },
            React.createElement('div', { className: 'snd-kv' },
              rows.map((r, i) => React.createElement('span', { key: 'k' + i, className: 'snd-kv-k' }, r[0]))
                .concat(rows.map((r, i) => React.createElement('span', { key: 'v' + i, className: 'snd-kv-v' }, r[1]))))))
      }

      function workspaceGroup() {
        const items = workspaceItems()
        if (items.length === 0) return null
        let mutedCount = 0
        for (const it of items) if (store.muted.indexOf(String(it.workspaceId)) >= 0) mutedCount += 1
        return React.createElement('div', { className: 'snd-grp' },
          React.createElement('div', { className: 'snd-grp-hd' },
            React.createElement('span', { className: 'snd-grp-name' }, T('工作区静音', 'Workspace mute')),
            React.createElement('span', { className: 'snd-grp-count' }, mutedCount + '/' + items.length)),
          // 说明只写一次（每行重复同一句话既占地方又吵）
          React.createElement('div', { className: 'snd-grp-note' },
            T('静音后该工作区的所有会话都不出声，侧栏行会显示标记。',
              'Muted workspaces stay silent; their sidebar rows show a mark.')),
          React.createElement('div', { className: 'snd-grid' }, items.map((it) => {
            const id = String(it.workspaceId)
            const muted = store.muted.indexOf(id) >= 0
            return React.createElement('div', { key: id, className: 'snd-row' + (muted ? ' off' : '') },
              React.createElement('div', { className: 'snd-row-hd' },
                React.createElement('span', { className: 'snd-row-name' }, workspaceLabelOf(it)),
                muted ? React.createElement('span', { className: 'snd-badge' }, T('静音', 'Muted')) : null,
                React.createElement('span', { className: 'snd-grow' }),
                switchButton(muted, () => toggleWorkspaceMute(id))))
          })))
      }

      return React.createElement('div', { className: 'snd-page' },
        React.createElement('div', { className: 'snd-hero' },
          React.createElement('div', { className: 'snd-hero-top' },
            React.createElement('div', null,
              React.createElement('div', { className: 'snd-title' }, T('声音提醒', 'Sound alerts')),
              React.createElement('div', { className: 'snd-sub' },
                enabledCount() + ' / ' + KIND_ORDER.length + T(' 个事件会提醒', ' events will alert') +
                (store.master ? '' : T('（总开关已关）', ' (master off)')))),
            React.createElement('span', { className: 'snd-grow' }),
            switchButton(store.master, () => { store.master = !store.master; bump() })),
          React.createElement('div', { className: 'snd-chips' },
            chip('webBeep', T('网页响铃', 'Browser sound'), store.webBeep, () => { store.webBeep = !store.webBeep; bump() }),
            chip('notify', T('网页通知', 'Web notifications'), store.notifyEnabled, () => {
              store.notifyEnabled = !store.notifyEnabled
              bump()
              if (store.notifyEnabled) requestNotifyPermission()
            }, store.notifyCap === false),
            chip('hostBeep', T('宿主提醒', 'Host alert'), store.hostBeep, () => {
              if (store.hostBeep) {
                store.hostBeep = false
                bump()
                host.call('sysset', { hostBeep: false }).catch(() => {})
                return
              }
              UI.confirmHost = true
              bump()
            }, store.capBeep === false)),
          // 只在两条「会出声」的通道都开着时才出现：同一台设备上只响一次
          store.webBeep && store.hostBeep === true ? React.createElement('div', { className: 'snd-dedupe' },
            React.createElement('span', { className: 'snd-dedupe-lbl' }, T('防双响', 'No double alert')),
            React.createElement('span', { className: 'snd-dedupe-hint' },
              onSameDevice()
                ? T('本页就在宿主这台机器上：开启后只响宿主那一声', 'This page runs on the host machine — turning it on keeps only the host alert')
                : T('本页在另一台设备上，不需要防双响', 'This page is on another device, so nothing is deduplicated')),
            React.createElement('span', { className: 'snd-grow' }),
            switchButton(store.dedupe, () => { store.dedupe = !store.dedupe; persist(); bump() })) : null),
        React.createElement('div', { className: 'snd-bulk' },
          React.createElement('button', { type: 'button', className: 'snd-btn', onClick: () => setAll(true) }, T('全部开启', 'All on')),
          React.createElement('button', { type: 'button', className: 'snd-btn', onClick: () => setAll(false) }, T('全部关闭', 'All off')),
          React.createElement('button', { type: 'button', className: 'snd-btn', onClick: resetDefaults }, T('恢复默认', 'Reset'))),
        KIND_GROUPS.map((g) => group(g)),
        workspaceGroup(),
        diagnostics(),
        React.createElement('div', { className: 'snd-foot' },
          React.createElement('b', null, T('总开关', 'Channels')),
          React.createElement('span', null, T('关掉哪个通道，就不再从它提醒',
            'Turn a channel off and it stops entirely')),
          React.createElement('b', null, T('每个事件', 'Per event')),
          React.createElement('span', null, T('卡片开关决定要不要响',
            'The card switch decides whether it alerts')),
          React.createElement('b', null, T('宿主提醒', 'Host alert')),
          React.createElement('span', null, T('三选一；选了响铃或通知就交给宿主。默认浏览器也会响，勾上「防双响」才只留宿主那一声',
            'Pick one; beep or notify hands the event to the host. The browser still plays by default — enable dedupe to keep only the host one'))),
        store.localDir !== null ? React.createElement('div', { className: 'snd-note' }, T('本地存储位置：', 'Local storage: ') + store.localDir) : null,
        store.saveError !== null ? React.createElement('div', { className: 'snd-note', style: { color: 'var(--dsw-alias-state-warn-label,#dd8629)' } }, store.saveError) : null,
        React.createElement('div', { className: 'snd-note' },
          versionText() + ' · ' + T('设置存浏览器，音频存本地磁盘；关页后只有宿主提醒生效。',
            'Settings in the browser, audio on disk; with the page closed only host alerts fire.')),
        UI.confirmHost ? hostModal() : null)
    }

    /* ---------------- 工作区静音（v0.5.10：设置页开关 + 标题旁只读标记） ---------------- */
    // 标记渲染在 body 下的独立覆盖层里（React 不管理这些节点），只按工作区行标题的
    // 屏幕坐标**移动位置**——不插入 React 子树、不删除，因此不存在「被重渲染冲掉再补回」
    // 的闪烁。滚动/尺寸变化/定时器只更新坐标。
    const WS_MARK_ATTR = 'data-chime-ws-mark'
    const WS_MARK_STATS = { rows: 0, matched: 0, shown: 0, tick: 0 }
    let overlayHost = null
    const overlayMarks = new Map() // wsId -> element
    const ICON_BELL_OFF_PLAIN = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + BELL_PATH + '"/>' +
      '<path d="' + SLASH_PATH + '" stroke="var(--dsw-alias-bg-surface,#151517)" stroke-width="5" stroke-linecap="round" fill="none"/>' +
      '<path d="' + SLASH_PATH + '" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>'

    function toggleWorkspaceMute(wsId) {
      const id = String(wsId)
      const i = store.muted.indexOf(id)
      if (i >= 0) store.muted.splice(i, 1)
      else store.muted.push(id)
      bump()
    }

    function workspaceTitleNode(row, title) {
      const all = row.querySelectorAll('span,div,button')
      let loose = null
      for (let i = 0; i < all.length; i++) {
        const el = all[i]
        if (el.children.length > 0) continue
        const text = el.textContent === null ? '' : el.textContent.trim()
        if (text === '') continue
        if (text === title) return el
        if (loose === null && text.indexOf(title) === 0) loose = el
      }
      return loose
    }

    // 设置导航项图标：v0.5.10 按「文字恰好等于分区标签、且有直属 svg」找行并打属性，
    // 图标由 CSS ::before 画。v0.6.2 起改为注册外壳的 settings.section.icon 槽
    // （见文件末尾的 NavBellIcon），这段只在**槽没渲染**的老版本上兜底：一旦页面上
    // 出现槽画出的 svg（NAV_ICON_ATTR），就清掉旧标记直接返回，免得两套图标叠在一起。
    const NAV_MARK_ATTR = 'data-chime-nav'
    function syncNavIcon() {
      try {
        if (typeof document === 'undefined') return
        if (document.querySelector('[' + NAV_ICON_ATTR + ']') !== null) {
          for (const el of document.querySelectorAll('[' + NAV_MARK_ATTR + ']')) {
            try { el.removeAttribute(NAV_MARK_ATTR) } catch (err) {}
          }
          return
        }
        const label = T('声音提醒', 'Sound Alerts')
        const svgs = document.querySelectorAll('svg')
        let best = null
        for (const svg of svgs) {
          const row = svg.parentElement
          if (!row || row.textContent === null || row.textContent === undefined) continue
          if (String(row.textContent).trim() !== label) continue
          // 图标与文字同在一个行容器里；子元素越少越可能是行本体
          if (best === null || row.children.length < best.children.length) best = row
        }
        for (const el of document.querySelectorAll('[' + NAV_MARK_ATTR + ']')) {
          if (el !== best) { try { el.removeAttribute(NAV_MARK_ATTR) } catch (err) {} }
        }
        if (best !== null) { try { best.setAttribute(NAV_MARK_ATTR, '1') } catch (err) {} }
      } catch (err) {}
    }

    function ensureOverlay() {
      if (overlayHost !== null) return overlayHost
      if (typeof document === 'undefined') return null
      const host = document.createElement('div')
      host.className = 'snd-ws-marks'
      try { document.body.appendChild(host) } catch (e) { return null }
      overlayHost = host
      return host
    }

    function syncWorkspaceMarks() {
      try {
        if (typeof document === 'undefined') return
        const host = ensureOverlay()
        if (host === null) return
        const items = workspaceItems()
        const rows = document.querySelectorAll('div[role="treeitem"]')
        WS_MARK_STATS.rows = rows.length
        WS_MARK_STATS.matched = 0
        WS_MARK_STATS.tick = Date.now()
        const seen = new Set()
        for (let i = 0; i < items.length; i++) {
          const it = items[i]
          if (!it || typeof it.workspaceId !== 'string') continue
          const wsId = String(it.workspaceId)
          if (store.muted.indexOf(wsId) < 0) continue
          const title = workspaceLabelOf(it)
          let titleEl = null
          let rowEl = null
          for (let r = 0; r < rows.length; r++) {
            const cand = workspaceTitleNode(rows[r], title)
            if (cand !== null) { titleEl = cand; rowEl = rows[r]; break }
          }
          if (titleEl === null || rowEl === null) continue
          WS_MARK_STATS.matched += 1
          let mark = overlayMarks.get(wsId)
          if (mark === undefined) {
            mark = document.createElement('span')
            mark.className = 'snd-ws-mark'
            mark.setAttribute(WS_MARK_ATTR, wsId)
            mark.title = T('该工作区已静音（设置 → 声音提醒 里可关闭）', 'This workspace is muted (turn it off in Settings → Sound alerts)')
            mark.innerHTML = ICON_BELL_OFF_PLAIN
            try { host.appendChild(mark) } catch (e) { continue }
            overlayMarks.set(wsId, mark)
          }
          const rect = rowEl.getBoundingClientRect()
          if (rect.width === 0 && rect.height === 0) continue
          // 位置：贴在该行「...」操作按钮的左侧（实测其矩形，不再猜偏移量）；
          // 没有按钮时退回行右侧内部 72px。
          const btns = rowEl.querySelectorAll('button')
          let anchorLeft = rect.right - 72
          if (btns.length > 0) {
            const last = btns[btns.length - 1]
            const br = last.getBoundingClientRect()
            if (br.width > 0) anchorLeft = br.left - 19
          }
          mark.style.left = Math.round(anchorLeft) + 'px'
          mark.style.top = Math.round(rect.top + rect.height / 2 - 7) + 'px'
          // 悬停中的行会浮现操作按钮，布局随之变化——此时隐藏标记，避免跳动与遮挡
          let hovering = false
          try { hovering = !!(rowEl.matches && rowEl.matches(':hover')) } catch (e) { hovering = false }
          mark.style.display = hovering ? 'none' : ''
          seen.add(wsId)
        }
        // 未静音 / 不在视野内的工作区：隐藏而非删除（删除会重新触发插入，容易抖动）
        overlayMarks.forEach(function (el, id) {
          if (!seen.has(id)) el.style.display = 'none'
        })
        WS_MARK_STATS.shown = seen.size
      } catch (err) {}
    }

    function teardownOverlay() {
      try {
        overlayMarks.forEach(function (el) { try { el.remove() } catch (e) {} })
        overlayMarks.clear()
        if (overlayHost !== null) { try { overlayHost.remove() } catch (e) {} }
        overlayHost = null
      } catch (err) {}
    }

    styles.insert(`
.snd-page{display:flex;flex-direction:column;gap:11px;font-size:13px;color:var(--dsw-alias-label-primary,#e7e9f0);padding-bottom:8px}
.snd-grow{flex:1}
.snd-hero{border:1.5px solid color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 20%,transparent);border-radius:13px;background:transparent;padding:11px 12px;display:flex;flex-direction:column;gap:9px}
.snd-hero-top{display:flex;align-items:center;gap:10px}
.snd-title{font-weight:700;font-size:13px}
.snd-sub{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-chips{display:flex;gap:7px;flex-wrap:wrap}
.snd-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);padding:4px 10px 4px 8px;font-size:11.5px;cursor:pointer;color:var(--dsw-alias-label-primary,#e7e9f0);font-family:inherit}
.snd-chip-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#adb2b8);flex:none}
.snd-chip-state{color:var(--dsw-alias-label-secondary,#9aa3b8);font-size:10.5px}
.snd-chip.on{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 16%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 55%,transparent)}
.snd-chip.on .snd-chip-dot{background:var(--dsw-alias-state-business-primary,#4d6bfe);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 18%,transparent)}
.snd-chip.dis{opacity:.5;cursor:default}
.snd-bulk{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.snd-grp{border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:12px;overflow:hidden;background:transparent}
.snd-grp-hd{display:flex;align-items:center;gap:7px;padding:7px 10px;cursor:pointer;user-select:none;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 7%,transparent)}
.snd-grp-caret{color:var(--dsw-alias-label-secondary,#9aa3b8);transition:transform .15s ease;display:inline-block;width:11px}
.snd-grp.closed .snd-grp-caret{transform:rotate(-90deg)}
.snd-grp-name{font-size:11.5px;font-weight:600}
.snd-grp-count{font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent);border-radius:999px;padding:0 6px}
.snd-grp-note{font-size:11.5px;line-height:1.45;color:var(--dsw-alias-label-tertiary,#8b90a0);padding:4px 10px 0}
.snd-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:9px}
@media (max-width:680px){.snd-grid{grid-template-columns:1fr}}
.snd-row{display:flex;flex-direction:column;gap:6px;border:1.5px solid color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 20%,transparent);border-radius:10px;background:transparent;padding:8px 9px}
.snd-row.off{opacity:.6}
.snd-row-hd{display:flex;align-items:center;gap:6px}
.snd-row-name{font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.snd-desc{font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:28px}
.snd-row-bd{display:flex;align-items:center;gap:5px}
.snd-badge{font-size:9.5px;padding:0 5px;border-radius:5px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 16%,transparent);color:var(--dsw-alias-state-warn-label,#dd8629);border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 35%,transparent);white-space:nowrap}
.snd-switch{flex:none;display:flex;align-items:center;width:36px;height:20px;padding:3px;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 18%,transparent);cursor:pointer;transition:background .15s ease,border-color .15s ease}
.snd-knob{width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 2px rgba(0,0,0,.28);transition:margin-left .16s ease}
.snd-switch.on{background:var(--dsw-alias-state-business-primary,#4d6bfe);border-color:var(--dsw-alias-state-business-primary,#4d6bfe)}
.snd-switch.on .snd-knob{margin-left:auto}
.snd-switch.dis{opacity:.45;cursor:default}
.snd-select-wrap{position:relative;display:inline-flex;flex:1;min-width:0}
.snd-select{appearance:none;-webkit-appearance:none;width:100%;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:7px;color:var(--dsw-alias-label-primary,#e7e9f0);font-size:11.5px;height:26px;padding:0 22px 0 7px;cursor:pointer;font-family:inherit}
.snd-row-bd .snd-select-wrap{flex:1}
.snd-select{color-scheme:light}
body[data-ds-dark-theme] .snd-select{color-scheme:dark}
.snd-select option,.snd-select optgroup{background-color:var(--dsw-alias-bg-overlay,#2c2c2e);color:var(--dsw-alias-label-primary,#e7e9f0)}
.snd-select-wrap::after{content:"";position:absolute;right:5px;top:50%;width:13px;height:13px;transform:translateY(-50%);background-color:var(--dsw-alias-label-secondary,#9aa3b8);-webkit-mask:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20d=%27M7.41%208.59L12%2013.17l4.59-4.58L18%2010l-6%206-6-6z%27/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20d=%27M7.41%208.59L12%2013.17l4.59-4.58L18%2010l-6%206-6-6z%27/%3E%3C/svg%3E") center/contain no-repeat;pointer-events:none}
.snd-ib{width:27px;height:27px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);color:var(--dsw-alias-label-secondary,#9aa3b8);cursor:pointer;flex:none;transition:background .12s ease,color .12s ease}
.snd-ib:hover{color:var(--dsw-alias-label-primary,#e7e9f0);background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent)}
.snd-ib svg{width:14px;height:14px;fill:currentColor}
.snd-ib.play svg{width:17px;height:17px;transform:translateX(1px)}
.snd-ib.off{color:var(--dsw-alias-state-warn-label,#dd8629);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 45%,transparent)}
.snd-vol{display:flex;align-items:center;gap:6px;margin-top:2px}
.snd-vol input[type=range]{flex:1;min-width:0;accent-color:var(--dsw-alias-state-business-primary,#4d6bfe)}
.snd-vol-val{flex:none;width:30px;text-align:right;font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);font-variant-numeric:tabular-nums}
.snd-hostrow{display:flex;align-items:center;gap:4px;padding-top:5px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(120,132,160,.3))}
.snd-host-label{font-size:10px;color:var(--dsw-alias-label-secondary,#9aa3b8);white-space:nowrap;flex:none}
.snd-hostrow .snd-select{height:24px;font-size:11px}
.snd-hostrow .snd-ib{width:24px;height:24px}
.snd-hostrow .snd-ib svg{width:13px;height:13px}
.snd-hostrow .snd-ib.play svg{width:15px;height:15px}
.snd-btn{display:inline-flex;align-items:center;justify-content:center;height:27px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent);border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:7px;color:var(--dsw-alias-label-primary,#e7e9f0);font-size:11.5px;padding:0 9px;cursor:pointer;transition:background .12s ease;font-family:inherit;white-space:nowrap}
.snd-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent)}
.snd-btn-mini{height:22px;padding:0 7px;font-size:10.5px;border-radius:6px}
.snd-diag{border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent)}
.snd-diag-hd{display:flex;align-items:center;gap:7px;padding:7px 10px;cursor:pointer;font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-diag.closed .snd-grp-caret{transform:rotate(-90deg)}
.snd-diag-bd{padding:0 10px 10px}
.snd-kv{display:grid;grid-template-columns:96px 1fr;gap:3px 9px;font-size:11px;color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-kv-k{color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-kv-v{color:var(--dsw-alias-label-primary,#e7e9f0)}
.snd-note{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa3b8);line-height:1.5}
.snd-ws-marks{position:fixed;inset:0;pointer-events:none;z-index:2147482000}
.snd-ws-mark{position:absolute;display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;color:var(--dsw-alias-state-warn-label,#dd8629);pointer-events:none}
.snd-ws-mark svg{width:14px;height:14px;fill:currentColor;display:block}
.snd-tip{position:fixed;z-index:2147483000;max-width:240px;background:var(--dsw-alias-tooltip-bg,#2c2c2e);color:var(--dsw-alias-label-primary-foreground,#fff);border-radius:6px;padding:4px 8px;font-size:11px;line-height:1.4;box-shadow:0 6px 18px rgba(0,0,0,.35);pointer-events:none;opacity:0;transform:translateY(2px);transition:opacity .12s ease,transform .12s ease;white-space:nowrap;font-family:inherit}
.snd-tip.on{opacity:1;transform:none}
.YDXeBa_projectRow.snd-keep-open.snd-keep-open .YDXeBa_rowActions{display:inline-flex}
[data-chime-nav]{display:flex;align-items:center;gap:8px}
[data-chime-nav] > svg{display:none}
[data-chime-nav]::before{content:"";width:16px;height:16px;flex:none;background-color:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23000%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M18%208A6%206%200%200%200%206%208c0%207-3%209-3%209h18s-3-2-3-9%27/%3E%3Cpath%20d=%27M13.73%2021a2%202%200%200%201-3.46%200%27/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23000%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27M18%208A6%206%200%200%200%206%208c0%207-3%209-3%209h18s-3-2-3-9%27/%3E%3Cpath%20d=%27M13.73%2021a2%202%200%200%201-3.46%200%27/%3E%3C/svg%3E") center/contain no-repeat}

/* ---- v0.6.0 视觉：行式布局 + DSH 控件尺寸（放在最后，覆盖上面的旧规则）---- */
.snd-page{gap:10px}
.snd-hero{background:transparent;border-radius:13px}
.snd-title{font-size:14px}
.snd-sub{font-size:12px}
.snd-chips{gap:7px}
.snd-chip{padding:5px 12px 5px 11px;font-size:13px}
.snd-chip-state{font-size:12px}
.snd-chip.on{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent);border-color:var(--dsw-alias-border-l2,rgba(120,132,160,.3))}
.snd-chip.on .snd-chip-state{color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-chip.on .snd-chip-dot{background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 16%,transparent)}
.snd-switch{width:36px;height:20px;padding:3px;border:0;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 18%,transparent)}
.snd-switch.on{background:var(--dsw-alias-label-primary,#e7e9f0);border:0}
.snd-switch:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 26%,transparent)}
.snd-switch.on:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 88%,transparent)}
.snd-knob{width:14px;height:14px;background:#fff;box-shadow:none}
body[data-ds-dark-theme] .snd-switch .snd-knob,html[data-ds-dark-theme] .snd-switch .snd-knob{background:#adb2b8}
body[data-ds-dark-theme] .snd-switch.on .snd-knob,html[data-ds-dark-theme] .snd-switch.on .snd-knob{background:#151517}
.snd-grid{grid-template-columns:1fr;gap:8px;padding:9px}
.snd-row{padding:8px 9px;gap:6px}
.snd-row-name{font-size:14px}
.snd-desc{font-size:12.5px;min-height:0;-webkit-line-clamp:3}
.snd-line{display:flex;align-items:center;gap:10px;min-height:30px;font-size:13px;color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-lbl{flex:none;white-space:nowrap}
.snd-ctl{display:flex;align-items:center;gap:7px;margin-left:auto;flex:none;min-width:0}
.snd-ctl .snd-select-wrap{width:238px;flex:none}
.snd-ctl .snd-vol{width:238px;margin:0}
.snd-detail{display:flex;flex-direction:column;gap:4px}
.snd-dedupe{display:flex;align-items:center;gap:8px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#9aa3b8)}
.snd-dedupe-lbl{flex:none;font-weight:600;color:var(--dsw-alias-label-primary,#e7e9f0)}
.snd-dedupe-hint{min-width:0;color:var(--dsw-alias-label-tertiary,#8b90a0)}
.snd-hint{font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#8b90a0)}
.snd-modal{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.45)}
.snd-modal-card{width:min(430px,100%);box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.28));border-radius:13px;background:var(--dsw-alias-bg-overlay,#2c2c2e);padding:16px 16px 12px;display:flex;flex-direction:column;gap:10px;box-shadow:0 12px 32px rgba(0,0,0,.35)}
.snd-modal-title{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary,#e7e9f0)}
.snd-modal-body{display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#a9adba)}
.snd-modal-acts{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
.snd-btn-accent{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 14%,transparent);color:var(--dsw-alias-label-primary,#e7e9f0);font-weight:600}
.snd-btn-accent:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 20%,transparent)}
.snd-select{height:30px;font-size:13px;border-radius:8px;padding:0 26px 0 10px}
.snd-select-wrap::after{right:8px}
.snd-ib{width:30px;height:30px;border-radius:8px}
.snd-ib svg{width:17px;height:17px}
.snd-ib.play svg{width:17px;height:17px}
.snd-vol{gap:8px}
.snd-vol input[type=range]{height:4px;accent-color:var(--dsw-alias-label-primary,#e7e9f0);cursor:pointer}
.snd-vol-val{width:32px;font-size:12px}
.snd-hostwrap{display:flex;flex-direction:column;gap:6px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(120,132,160,.3))}
.snd-seg{display:inline-flex;height:30px;border:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3));border-radius:8px;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 4%,transparent)}
.snd-seg-btn{display:inline-flex;align-items:center;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#9aa3b8);font-size:13px;padding:0 13px;cursor:pointer;font-family:inherit;transition:background .12s ease}
.snd-seg-btn+.snd-seg-btn{border-left:1px solid var(--dsw-alias-border-l2,rgba(120,132,160,.3))}
.snd-seg-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent)}
.snd-seg-btn.on{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 11%,transparent);color:var(--dsw-alias-label-primary,#e7e9f0)}
.snd-seg-btn.on:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e7e9f0) 16%,transparent)}
.snd-foot{display:grid;grid-template-columns:56px 1fr;gap:5px 12px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#9aa3b8);border-top:1px solid var(--dsw-alias-border-l1,rgba(120,132,160,.18));padding-top:8px;line-height:1.5}
.snd-foot b{color:var(--dsw-alias-label-primary,#e7e9f0);font-weight:600}
/* ---- v0.6.2 外观：跟 tts 设置页同一套 DSH 规格（结构不动，只换皮）---- */
/* 分组卡与行：页面层 / 卡 layer-2 / 卡内输入 layer-1 */
.snd-grp{border:.5px solid var(--dsw-alias-border-l4,rgba(255,255,255,.16));border-radius:12px;background:var(--dsw-alias-bg-layer-2,#1f1f1f);overflow:hidden}
.snd-grp-hd{padding:10px 12px;background:transparent;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}
.snd-grp-name{font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary,#f2f3f5)}
.snd-grp-count{font-size:11px;line-height:18px;padding:0 8px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-secondary,#9aa0a6)}
.snd-grp-note{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#9aa0a6);padding:8px 12px 0}
.snd-grid{gap:8px;padding:8px 12px 12px}
.snd-row{border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#141414);padding:10px 12px;gap:6px}
.snd-row.off{opacity:.65}
.snd-row-name{font-size:14px;line-height:22px;font-weight:400}
.snd-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#9aa0a6);min-height:0;-webkit-line-clamp:3}
.snd-line{min-height:32px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.snd-hostwrap{border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}
/* 开关：DSH primitive（36×20、2px 内边距、16px 圆点、corner-shape:round） */
.snd-switch{width:36px;height:20px;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3,#ffffff29)}
.snd-switch.on{background:var(--dsw-alias-brand-primary,#f2f3f5)}
.snd-switch:hover{background:var(--dsw-alias-border-l3,#ffffff29)}
.snd-switch.on:hover{background:var(--dsw-alias-brand-primary,#f2f3f5)}
.snd-knob{width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-primary-foreground,#1a1a1a);box-shadow:none;transition:margin-left .12s ease}
.snd-switch:not(.on) .snd-knob{background:var(--dsw-alias-switch-thumb,#9aa0a6)}
/* 下拉：DSH 的 chip + 菜单；原生 select 只做隐藏的值载体 */
.snd-select-wrap{position:relative;display:inline-flex;flex:0 0 auto;min-width:120px;max-width:360px;vertical-align:top}
.snd-select-wrap::after{display:none}
.snd-select-native{position:absolute;left:0;top:0;width:1px;height:1px;margin:0;padding:0;border:0;opacity:0;pointer-events:none;overflow:hidden;clip:rect(0 0 0 0)}
.snd-select{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;width:100%;max-width:100%;height:32px;margin:0;padding:0 8px 0 10px;border:0;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-primary,#f2f3f5);font-family:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;outline:none;appearance:none;-webkit-appearance:none}
.snd-select:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}
.snd-select:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4d6bfe))}
.snd-select:disabled{opacity:.6;cursor:default}
.snd-select-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.snd-select-chev{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-caption,#81858c);transition:transform 120ms ease}
.snd-select[aria-expanded=true] .snd-select-chev{transform:rotate(180deg)}
.snd-hostrow .snd-select,.snd-hostrow .snd-select-wrap{height:auto;width:auto}
.snd-menu{position:fixed;z-index:2147483000;box-sizing:border-box;display:flex;flex-direction:column;padding:4px;overflow-y:auto;border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-layer-3,#262626));backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:var(--dsw-elevation-prominent,0 10px 30px rgba(0,0,0,.45))}
.snd-opt{box-sizing:border-box;display:flex;align-items:center;gap:6px;min-height:34px;padding:6px 8px;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary,#f2f3f5);font-size:13px;line-height:20px;text-align:left;cursor:pointer}
.snd-opt[data-active=true]{background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}
.snd-opt[aria-disabled=true]{opacity:.4;cursor:not-allowed}
.snd-opt-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.snd-opt-check{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-primary,#f2f3f5);visibility:hidden}
.snd-opt[aria-selected=true] .snd-opt-check{visibility:visible}
/* 三选一：DSH 的 Segmented（轨道 layer-3、选中块 layer-1 + soft 阴影） */
.snd-seg{display:inline-flex;height:32px;padding:2px;gap:2px;border:0;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3,#262626);overflow:visible}
.snd-seg-btn{display:inline-flex;align-items:center;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:13px;line-height:20px;padding:0 12px;cursor:pointer;font-family:inherit}
.snd-seg-btn+.snd-seg-btn{border-left:0}
.snd-seg-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#ffffff14);color:var(--dsw-alias-label-primary,#f2f3f5)}
.snd-seg-btn.on{background:var(--dsw-alias-bg-layer-1,#141414);color:var(--dsw-alias-label-primary,#f2f3f5);box-shadow:var(--dsw-elevation-soft,0 1px 2px rgba(0,0,0,.35))}
.snd-seg-btn.on:hover{background:var(--dsw-alias-bg-layer-1,#141414)}
/* 滑条：14px 圆点 + 4px 槽，圆点与槽都退回圆弧 */
.snd-vol input[type=range]{flex:1;min-width:0;box-sizing:border-box;height:18px;margin:0;padding:0;appearance:none;-webkit-appearance:none;outline:none;cursor:pointer;background:linear-gradient(var(--dsw-alias-border-l2,rgba(255,255,255,.12)),var(--dsw-alias-border-l2,rgba(255,255,255,.12))) center/100% 4px no-repeat}
.snd-vol input[type=range]::-webkit-slider-runnable-track{height:4px;background:transparent}
.snd-vol input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;box-sizing:border-box;width:14px;height:14px;margin-top:-5px;border:2px solid var(--dsw-alias-bg-layer-1,#141414);border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-business-primary,#4d6bfe)}
.snd-vol input[type=range]::-moz-range-track{height:4px;background:transparent}
.snd-vol input[type=range]::-moz-range-thumb{box-sizing:border-box;width:14px;height:14px;border:2px solid var(--dsw-alias-bg-layer-1,#141414);border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-business-primary,#4d6bfe)}
.snd-vol-val{width:36px;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
/* 按钮 / 图标键 / 徽章 / chip：同一套 token，胶囊都补 corner-shape */
.snd-btn{height:32px;border:0;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-primary,#f2f3f5);font-size:13px;padding:0 12px}
.snd-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}
.snd-btn-mini{height:26px;padding:0 9px;font-size:12px;border-radius:var(--dsw-radius-sm,8px)}
.snd-ib{width:32px;height:32px;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.snd-ib:hover{background:var(--dsw-alias-interactive-bg-hover,#ffffff14);color:var(--dsw-alias-label-primary,#f2f3f5)}
.snd-badge{border-radius:999px;corner-shape:round;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:var(--dsw-alias-bg-layer-3,#262626);color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:11px;line-height:18px;padding:0 8px}
.snd-chip{border-radius:999px;corner-shape:round;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:var(--dsw-alias-bg-layer-1,#141414)}
.snd-chip.on{border-color:transparent;background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}
.snd-foot{border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));font-size:12px;line-height:18px}
.snd-tip{border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-tooltip-bg,#2c2c2e);color:var(--dsw-alias-tooltip-label,#fff);font-size:13px;line-height:20px;padding:3px 7px;box-shadow:none}
.snd-modal-card{border:0;border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-bg-layer-2,#1f1f1f);box-shadow:var(--dsw-elevation-prominent,0 10px 30px rgba(0,0,0,.45))}
.snd-btn-accent{background:var(--dsw-alias-brand-primary,#f2f3f5);color:var(--dsw-alias-label-primary-foreground,#1a1a1a);font-weight:600}
.snd-btn-accent:hover{background:var(--dsw-alias-brand-primary,#f2f3f5);opacity:.9}
`)

    // 语言变化后重注册：外壳的导航列表靠注册账本（ledger）的 bump 触发重渲染。
    // 文字本身由 label thunk 每次投影重读，所以 id 保持不变。
    let settingsDispose = null
    function registerSettings() {
      if (settingsDispose !== null) { try { settingsDispose() } catch (err) {} }
      settingsDispose = slots.inject('settings.section', () => slots.register(
        {
          name: 'settings.section',
          id: 'chime-alerts',
          order: 25,
          // thunk：外壳每次投影都重新调用（SlotLabel = string | (() => string)）
          label: () => T('声音提醒', 'Sound Alerts'),
        },
        () => React.createElement(SettingsPage)
      ))
    }
    registerSettings()

    // 导航图标（v0.6.2）：注册进外壳的 settings.section.icon 槽，id 与分区一致。
    // 槽未声明时 slots.inject 是惰性的（回调不执行、不抛错），老版本仍走 syncNavIcon 的 DOM 兜底。
    let iconDispose = null
    iconDispose = slots.inject('settings.section.icon', () => slots.register(
      {
        name: 'settings.section.icon',
        id: 'chime-alerts',
        order: 25,
      },
      NavBellIcon
    ))
    ctx.effect(() => () => { if (iconDispose !== null) { try { iconDispose() } catch (err) {} } })
    ctx.effect(() => () => { if (settingsDispose !== null) { try { settingsDispose() } catch (err) {} } })

  }
}
