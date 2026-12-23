sub init()
    initStartupAnimation()
    initServerSettings()
    m.lowMemory = false
    m.launchComplete = false
    m.launchDialog = false
    m.pendingDeepLink = invalid
    m.deepLinkShow = invalid
    m.resolvingDeepLink = false
    m.playbackGuideIndex = -1
    m.pageContent = m.top.findNode("pageContent")
    m.pageScrollAnimation = m.top.findNode("pageScrollAnimation")
    m.pageScrollInterpolator = m.top.findNode("pageScrollInterpolator")
    m.scrollUniformBackground = m.top.findNode("scrollUniformBackground")
    m.shelf1 = m.top.findNode("shelf1")
    m.shelf2 = m.top.findNode("shelf2")
    m.shelf1Label = m.top.findNode("shelf1Label")
    m.shelf2Label = m.top.findNode("shelf2Label")
    m.pageScrollTrack = m.top.findNode("pageScrollTrack")
    m.pageScrollThumb = m.top.findNode("pageScrollThumb")
    m.status = m.top.findNode("status")
    m.serverLabel = m.top.findNode("server")
    m.connectionLabel = m.top.findNode("connection")
    m.background = m.top.findNode("background")
    m.sidebar = m.top.findNode("sidebar")
    m.hero = m.top.findNode("hero")
    m.musicHero = m.top.findNode("musicHero")
    m.musicHeroTitle = m.top.findNode("musicHeroTitle")
    m.musicHeroMeta = m.top.findNode("musicHeroMeta")
    m.musicHeroArt = m.top.findNode("musicHeroArt")
    m.musicHeroItem = invalid
    m.heroPoster = m.top.findNode("heroPoster")
    m.heroTile = m.top.findNode("heroTile")
    m.sceneBackdrop = m.top.findNode("sceneBackdrop")
    m.heroTitle = m.top.findNode("heroTitle")
    m.heroMeta = m.top.findNode("heroMeta")
    m.heroEyebrow = m.top.findNode("heroEyebrow")
    m.heroPlayButton = m.top.findNode("heroPlayButton")
    m.heroDetailsButton = m.top.findNode("heroDetailsButton")
    m.title = m.top.findNode("title")
    m.video = m.top.findNode("video")
    m.musicActive = false
    m.musicStarting = false
    m.musicEnded = false
    m.musicQueue = []
    m.musicIndex = -1
    m.musicScreen = m.top.findNode("musicScreen")
    m.musicArt = m.top.findNode("musicArt")
    m.musicTitle = m.top.findNode("musicTitle")
    m.musicSubtitle = m.top.findNode("musicSubtitle")
    m.musicCount = m.top.findNode("musicCount")
    m.musicStatus = m.top.findNode("musicStatus")
    m.musicTime = m.top.findNode("musicTime")
    m.video.observeField("position", "onMusicPosition")
    m.previewVideo = m.top.findNode("previewVideo")
    ' Some Roku firmware starts Video at its intrinsic size unless both the
    ' scene definition and runtime size are supplied. Keep the trailer a
    ' full-width hero rather than the small centered video plane.
    m.previewVideo.translation = [0, 0]
    m.previewVideo.width = 640
    m.previewVideo.height = 360
    m.previewVideo.scale = [2.0, 2.0]
    m.manualFocusBorder = m.top.findNode("manualFocusBorder")
    m.focusPopup = m.top.findNode("focusPopup")
    m.focusPopupPoster = m.top.findNode("focusPopupPoster")
    m.focusPopupTitle = m.top.findNode("focusPopupTitle")
    m.focusPopupMeta = m.top.findNode("focusPopupMeta")
    m.focusPopupDetails = m.top.findNode("focusPopupDetails")
    m.previewDelay = m.top.findNode("previewDelay")
    m.focusPopupTimer = m.top.findNode("focusPopupTimer")
    m.rowScrollTimer = m.top.findNode("rowScrollTimer")
    m.cardTrailerItem = invalid
    m.cardTrailerVideo = m.top.findNode("cardTrailerVideo")
    m.cardTrailerDelay = m.top.findNode("cardTrailerDelay")
    m.guideBackground = m.top.findNode("guideBackground")
    m.guideTitle = m.top.findNode("guideTitle")
    m.guideMeta = m.top.findNode("guideMeta")
    m.guideChannelHeader = m.top.findNode("guideChannelHeader")
    m.guideTimeHeaders = [
        m.top.findNode("guideTime0")
        m.top.findNode("guideTime1")
        m.top.findNode("guideTime2")
        m.top.findNode("guideTime3")
    ]
    m.guideGrid = m.top.findNode("guideGrid")
    m.guidePanel = m.top.findNode("guidePanel")
    m.guidePanelPoster = m.top.findNode("guidePanelPoster")
    m.guidePanelChannel = m.top.findNode("guidePanelChannel")
    m.guidePanelTitle = m.top.findNode("guidePanelTitle")
    m.guidePanelWhen = m.top.findNode("guidePanelWhen")
    m.guidePanelProgress = m.top.findNode("guidePanelProgress")
    m.guidePanelText = m.top.findNode("guidePanelText")
    m.guideNow = {}
    m.navGrid = m.top.findNode("navGrid")
    m.navSelection = m.top.findNode("navSelection")
    m.navAccent = m.top.findNode("navAccent")
    m.navTooltip = m.top.findNode("navTooltip")
    m.navEntries = [
        { section: "home", label: "Home", icon: "pkg:/images/nav-home.png" }
        { section: "tvShowsHub", label: "TV Shows", icon: "pkg:/images/nav-tv.png" }
        { section: "moviesHub", label: "Movies", icon: "pkg:/images/nav-movies.png" }
        { section: "musicHub", label: "Music", icon: "pkg:/images/nav-music.png" }
        { section: "iptv", label: "Live TV", icon: "pkg:/images/nav-live.png" }
        { section: "musicVideosHub", label: "Music Videos", icon: "pkg:/images/nav-videos.png" }
        { section: "search", label: "Search", icon: "pkg:/images/nav-search.png" }
        { section: "settings", label: "Settings", icon: "" }
    ]
    m.navIndex = 0
    m.navActive = false
    m.manualShelfFocus = false
    m.manualItemIndex = 0
    m.shelfWindowStart = 0
    renderNavSelection()
    m.currentView = "profiles"
    m.currentSection = ""
    m.currentPage = 0
    m.currentShowName = ""
    m.isHub = false
    m.loader = invalid
    m.previewLoader = invalid
    m.hubLoaded = 0
    m.hubTotal = 0
    m.hubNextPage = 0
    m.hubLoading = false
    m.backStack = []
    m.musicVideoQueue = []
    m.musicVideoIndex = -1
    m.musicVideoStarting = false
    m.previewPlaying = false
    m.previewLoading = false
    m.previewFailed = false
    m.previewQueue = []
    m.previewIndex = 0
    m.unavailablePreviews = {}
    m.lastCompletedPreview = ""
    m.previewCandidate = invalid
    m.pageScrolled = false
    m.pageScrollIndex = 0
    m.rowScrollBusy = false
    m.pendingShelfStart = -1
    m.pendingScrollDirection = ""
    m.scrollPreviewContent = invalid
    m.shelf1.observeField("itemSelected", "onShelf1Selected")
    m.shelf2.observeField("itemSelected", "onShelf2Selected")
    m.shelf1.observeField("itemFocused", "onShelf1Focused")
    m.shelf2.observeField("itemFocused", "onShelf2Focused")
    m.guideGrid.observeField("itemSelected", "onGuideSelected")
    m.guideGrid.observeField("itemFocused", "onGuideFocused")
    m.navGrid.observeField("itemSelected", "onNavSelected")
    m.navGrid.observeField("itemFocused", "onNavFocused")
    buildNavigationMenu()
    initLibraryGrid()
    m.video.observeField("state", "onVideoState")
    initDoorbell()
    m.previewVideo.observeField("state", "onPreviewVideoState")
    m.previewDelay.observeField("fire", "onPreviewDelay")
    m.cardTrailerDelay.observeField("fire", "onCardTrailerDelay")
    m.cardTrailerVideo.observeField("state", "onCardTrailerState")
    m.focusPopupTimer.observeField("fire", "onFocusPopupTimeout")
    m.rowScrollTimer.observeField("fire", "onRowScrollFinished")
    m.heroPlayButton.observeField("buttonSelected", "onHeroPlaySelected")
    m.heroDetailsButton.observeField("buttonSelected", "onHeroDetailsSelected")
    m.top.observeField("serverUrl", "onServerChanged")
    applySavedTheme()
    m.volumeLeveling = CreateObject("roRegistrySection", "Orion").Read("volumeLeveling") <> "off"

    server = normalizeServer(m.top.serverUrl)
    m.lastLoadedServer = ""
    if server = "" then
        m.status.text = "Press * to connect Orion."
        m.connectionLabel.text = "No Orion server configured — press * to connect"
    else
        m.lastLoadedServer = server
        loadCurrentServer()
    end if
    m.top.setFocus(true)
end sub

sub onServerChanged()
    server = normalizeServer(m.top.serverUrl)
    if server = "" then
        if m.startupActive = true then return
        openServerDialog()
        return
    end if
    if server = m.lastLoadedServer then return
    m.lastLoadedServer = server
    loadCurrentServer()
end sub

sub loadCurrentServer()
    if normalizeServer(m.top.serverUrl) = "" then return
    registry = CreateObject("roRegistrySection", "Orion")
    m.token = registry.Read("userToken")
    if m.token <> "" then loadHome() else loadProfiles()
end sub

sub loadProfiles()
    m.currentView = "profiles"
    m.currentSection = ""
    m.serverLabel.text = "Server: " + normalizeServer(m.top.serverUrl) + "   •   * Server settings"
    m.status.text = "Loading Orion profiles..."
    m.connectionLabel.text = "Connecting to Orion…"
    startLoader("profiles", "", 0, "", "", "")
end sub

sub loadHome()
    m.currentView = "home"
    m.currentSection = ""
    m.currentPage = 0
    m.isHub = false
    m.serverLabel.text = "Server: " + normalizeServer(m.top.serverUrl) + "   •   * Settings"
    m.status.text = "Loading your Orion library..."
    m.connectionLabel.text = "Connected to Orion"
    startLoader("home", "", 0, "", "", "")
end sub

sub loadBrowse(section as String, page as Integer)
    if isGridSection(section) then
        title = m.gridNextTitle
        m.gridNextTitle = ""
        openGrid(section, title, 0, "")
        return
    end if
    m.gridNextTitle = ""
    m.currentView = "browse"
    m.currentSection = section
    m.currentPage = page
    m.isHub = false
    m.status.text = "Loading " + sectionLabel(section) + "..."
    startLoader("browse", section, page, "", "", "")
end sub

sub loadMediaHub(mediaType as String)
    stopPreview()
    setGuideVisible(false)
    m.currentView = "browse"
    m.currentSection = mediaType
    m.currentPage = 0
    m.isHub = true
    m.status.text = "Loading " + sectionLabel(mediaType) + "..."
    startLoader("hub", mediaType, 0, "", "", "")
end sub

sub loadSearch(query as String)
    m.currentView = "browse"
    m.currentSection = "search"
    m.currentPage = 0
    m.isHub = false
    stopPreview()
    m.status.text = "Searching Orion for " + query + "..."
    startLoader("search", "", 0, query, "", "")
end sub

sub loadGuide()
    stopPreview()
    hideFocusPopup()
    m.currentView = "guide"
    m.currentSection = "iptv"
    m.isHub = false
    m.status.text = "Loading Live TV guide..."
    startLoader("guide", "", 0, "", "", "")
end sub

sub loadEpisodes(showName as String)
    stopPreview()
    m.currentView = "episodes"
    m.currentShowName = showName
    m.isHub = false
    m.status.text = "Loading " + showName + "..."
    startLoader("episodes", "", 0, showName, "", "")
end sub

sub startLogin(userName as String, credential as String)
    m.status.text = "Signing in " + userName + "..."
    startLoader("login", "", 0, "", userName, credential)
end sub

sub startLoader(mode as String, section as String, page as Integer, showName as String, userName as String, credential as String)
    if normalizeServer(m.top.serverUrl) = "" then return
    cancelLoader()
    if mode <> "hubPage" and mode <> "queuePage" then
        stopPreview()
        m.previewFailed = false
        m.scrollPreviewContent = invalid
        m.hubLoading = false
        setMusicHeroVisible(false)
        m.musicHeroItem = invalid
        m.hubFeatureItem = invalid
        ' Keep the menu responsive while the requested library is loading.
        if m.shelfContent <> invalid then showNavigationMenu()
        m.status.visible = true
    end if
    m.startupPendingPayload = false
    m.startupPendingError = false
    m.loader = CreateObject("roSGNode", "OrionLoadTask")
    m.loader.serverUrl = normalizeServer(m.top.serverUrl)
    m.loader.mode = mode
    m.loader.section = section
    m.loader.page = page
    m.loader.showName = showName
    m.loader.token = m.token
    m.loader.userName = userName
    m.loader.credential = credential
    m.loader.observeField("payload", "onLibraryLoaded")
    m.loader.observeField("error", "onLibraryError")
    print "[Orion Load] start mode="; mode; " section="; section; " page="; page
    m.loader.control = "RUN"
end sub

sub cancelLoader()
    m.deepLinkShow = invalid
    if m.loader = invalid then return
    if m.loader.state = "run" then print "[Orion Load] cancel mode="; m.loader.mode; " section="; m.loader.section
    m.loader.unobserveField("payload")
    m.loader.unobserveField("error")
    m.loader.control = "STOP"
    m.loader = invalid
    m.hubLoading = false
end sub

sub startVideoPlayback(item as Object)
    stopPreview()
    hideFocusPopup()
    if item.mediaId = "" then
        m.status.text = "This item is missing its Orion media id."
        return
    end if
    m.pendingPlaybackTitle = item.title
    m.status.text = "Preparing " + item.title + "..."
    cancelLoader()
    m.loader = CreateObject("roSGNode", "OrionLoadTask")
    m.loader.serverUrl = normalizeServer(m.top.serverUrl)
    m.loader.mode = "play"
    m.loader.volumeLeveling = m.volumeLeveling
    m.loader.mediaId = item.mediaId
    m.loader.token = m.token
    m.loader.observeField("payload", "onLibraryLoaded")
    m.loader.observeField("error", "onLibraryError")
    m.loader.control = "RUN"
end sub

' ── Background trailer previews ─────────────────────────────────────────────
sub requestHomePreview()
    if m.startupActive or m.currentView <> "home" or m.previewPlaying then return
    ' Not set until Home has rendered once.
    if m.homeTrailers <> invalid then
        if not m.homeTrailers then return
    end if
    startPreviewLoader("homePreview", "", "")
end sub

sub setLibraryPreviewQueue(section as String, items as Dynamic)
    if items = invalid then return
    tv = section = "tvShows" or Left(section, 14) = "genre:tvShows:" or Left(section, 16) = "network:tvShows:"
    movies = section = "movies" or Left(section, 13) = "genre:movies:" or Left(section, 15) = "network:movies:"
    if not tv and not movies then return

    seen = {}
    for each item in items
        kind = stringValue(item, "kind")
        if (tv and kind = "show") or (movies and (kind = "movie" or kind = "video")) then
            title = stringValue(item, "title")
            id = stringValue(item, "id")
            showName = ""
            if tv then
                showName = stringValue(item, "showName")
                if showName = "" then showName = title
            end if
            key = id
            if tv then key = showName
            if key <> "" and not seen.DoesExist(key) then
                seen[key] = true
                m.previewQueue.Push({ key: key, id: id, title: title, showName: showName, item: item })
            end if
        end if
    end for
end sub

function canRotatePreviews() as Boolean
    return m.currentView = "browse" and m.previewQueue.Count() > 0 and m.cardTrailerItem = invalid and not m.pageScrolled and not m.rowScrollBusy and not m.lowMemory and not m.video.visible and not m.settingsPage.visible and m.top.dialog = invalid and m.loader = invalid
end function

sub scheduleLibraryPreview()
    m.previewDelay.control = "stop"
    if not canRotatePreviews() then return
    m.previewDelay.control = "start"
end sub

sub onPreviewDelay()
    if canRotatePreviews() then requestNextLibraryPreview()
end sub

sub requestNextLibraryPreview()
    if not canRotatePreviews() or m.previewLoading or m.previewPlaying then return
    count = m.previewQueue.Count()
    for attempt = 1 to count
        candidate = m.previewQueue[m.previewIndex]
        m.previewIndex = (m.previewIndex + 1) mod count
        if candidate.key <> m.lastCompletedPreview and not m.unavailablePreviews.DoesExist(candidate.key) then
            m.previewCandidate = candidate
            startPreviewLoader("libraryPreview", candidate.showName, candidate.id)
            return
        end if
    end for
end sub

sub startPreviewLoader(mode as String, showName as String, mediaId as String)
    if m.lowMemory or m.previewLoading then return
    if m.cardTrailerItem = invalid and (m.previewFailed or m.pageScrolled) then return
    m.previewLoading = true
    m.previewLoader = CreateObject("roSGNode", "OrionLoadTask")
    m.previewLoader.serverUrl = normalizeServer(m.top.serverUrl)
    m.previewLoader.mode = mode
    m.previewLoader.showName = showName
    m.previewLoader.mediaId = mediaId
    m.previewLoader.token = m.token
    m.previewLoader.observeField("payload", "onPreviewLoaded")
    m.previewLoader.observeField("error", "onPreviewError")
    m.previewLoader.control = "RUN"
end sub

sub onPreviewLoaded(event as Object)
    if m.previewLoader = invalid then return
    if event = invalid then return
    if not m.previewLoader.isSameNode(event.getRoSGNode()) then return
    if m.lowMemory then return
    if m.previewLoader.payload = "" then return
    payload = m.previewLoader.payload
    m.previewLoader.unobserveField("payload")
    m.previewLoader.unobserveField("error")
    m.previewLoader = invalid
    m.previewLoading = false
    data = ParseJson(payload)
    if m.cardTrailerItem <> invalid then
        playCardTrailer(stringValue(data, "url"))
        return
    end if
    if m.pageScrolled then return
    if data = invalid then return
    kind = stringValue(data, "previewKind")
    if kind = "home" and m.currentView <> "home" then return
    if m.video.visible then return
    url = stringValue(data, "url")
    if kind = "library" then
        if not canRotatePreviews() or m.previewCandidate = invalid then return
        if url = "" then
            m.unavailablePreviews[m.previewCandidate.key] = true
            requestNextLibraryPreview()
            return
        end if
        candidate = m.previewCandidate
        data.previewKind = "movieHub"
        if candidate.showName <> "" then data.previewKind = "tvHub"
        data.showName = candidate.title
        data.lookupShowName = candidate.showName
        data.movieId = candidate.id
        data.year = stringValue(candidate.item, "year")
        data.rating = stringValue(candidate.item, "rating")
        data.description = stringValue(candidate.item, "description")
        data.thumbnail = imageUrl(stringValue(candidate.item, "thumbnail"))
    end if
    if url = "" then return
    showPreviewHero(data)
    showName = stringValue(data, "showName")
    content = CreateObject("roSGNode", "ContentNode")
    content.title = showName
    content.url = url
    content.streamFormat = "mp4"
    m.previewVideo.control = "stop"
    m.previewVideo.content = content
    m.previewVideo.visible = true
    m.previewPlaying = true
    m.previewVideo.control = "play"
end sub

' Keep the left hero copy tied to the trailer on screen. Shelf focus can move
' independently, but it must not replace the active trailer's title or details.
sub showPreviewHero(data as Object)
    m.previewHeroData = data
    m.previewPlayShowName = stringValue(data, "lookupShowName")
    showName = stringValue(data, "showName")
    if showName = "" then showName = stringValue(data, "title")
    if showName = "" then showName = stringValue(data, "seriesTitle")
    if showName = "" then showName = stringValue(data, "folderName")
    title = showName
    year = stringValue(data, "year")
    rating = stringValue(data, "rating")
    description = stringValue(data, "description")
    meta = year
    if rating <> "" then
        if meta <> "" then meta = meta + "  •  "
        meta = meta + rating
    end if
    if description <> "" then
        if meta <> "" then meta = meta + Chr(10)
        meta = meta + description
    end if

    kind = stringValue(data, "previewKind")
    trailerItem = invalid
    if kind <> "movieHub" then trailerItem = findShowItem(showName)
    if trailerItem <> invalid then
        title = trailerItem.title
        if meta = "" then meta = trailerItem.shortDescriptionLine1
    end if

    if kind = "movieHub" then
        if title = "" then title = "Movie"
        if meta = "" then meta = "Movie"
        m.heroEyebrow.text = "Movies"
    else
        if title = "" then title = "TV Show"
        if meta = "" then meta = "TV Show"
        m.heroEyebrow.text = "TV Shows"
    end if
    m.heroTitle.text = title
    m.heroMeta.text = meta
end sub

sub onHeroPlaySelected()
    previewKind = ""
    if m.previewHeroData <> invalid then previewKind = stringValue(m.previewHeroData, "previewKind")
    if previewKind = "movieHub" then
        movieItem = findMediaItem(stringValue(m.previewHeroData, "movieId"))
        if movieItem <> invalid then activateItem(movieItem)
        return
    else if previewKind = "tvHub" then
        showName = stringValue(m.previewHeroData, "lookupShowName")
        if showName = "" then showName = stringValue(m.previewHeroData, "showName")
        if showName <> "" then
            pushCurrentLocation()
            loadEpisodes(showName)
        end if
        return
    else if m.isHub and m.hubFeatureItem <> invalid then
        activateItem(m.hubFeatureItem)
        return
    end if
    showName = m.previewPlayShowName
    if showName = "" and m.previewHeroData <> invalid then showName = stringValue(m.previewHeroData, "lookupShowName")
    if showName = "" and m.previewHeroData <> invalid then showName = stringValue(m.previewHeroData, "showName")
    if showName = "" and m.previewHeroData <> invalid then showName = stringValue(m.previewHeroData, "seriesTitle")
    if showName = "" and m.previewHeroData <> invalid then showName = stringValue(m.previewHeroData, "title")
    if showName = "" and m.previewHeroData <> invalid then showName = stringValue(m.previewHeroData, "folderName")
    if showName = "" then return
    pushCurrentLocation()
    loadEpisodes(showName)
end sub

sub onHeroDetailsSelected()
    previewKind = ""
    if m.previewHeroData <> invalid then previewKind = stringValue(m.previewHeroData, "previewKind")
    if m.isHub and previewKind <> "movieHub" and previewKind <> "tvHub" and m.hubFeatureItem <> invalid then
        showFocusPopup(m.hubFeatureItem, 0)
        return
    end if
    if m.previewHeroData = invalid then return
    title = stringValue(m.previewHeroData, "showName")
    if title = "" then title = stringValue(m.previewHeroData, "title")
    if title = "" then title = stringValue(m.previewHeroData, "folderName")
    year = stringValue(m.previewHeroData, "year")
    rating = stringValue(m.previewHeroData, "rating")
    meta = year
    if rating <> "" then
        if meta <> "" then meta = meta + "  •  "
        meta = meta + rating
    end if
    m.focusPopup.translation = [206, 260]
    m.focusPopupPoster.uri = stringValue(m.previewHeroData, "thumbnail")
    m.focusPopupPoster.visible = m.focusPopupPoster.uri <> ""
    m.focusPopupTitle.text = title
    m.focusPopupMeta.text = meta
    m.focusPopupDetails.text = stringValue(m.previewHeroData, "description")
    m.focusPopup.visible = true
    m.focusPopupTimer.control = "stop"
    m.focusPopupTimer.control = "start"
end sub

function findShowItem(showName as String) as Dynamic
    if showName = "" or m.shelfContent = invalid then return invalid
    target = LCase(showName)
    for rowIndex = 0 to m.shelfContent.getChildCount() - 1
        row = m.shelfContent.getChild(rowIndex)
        if row <> invalid then
            for itemIndex = 0 to row.getChildCount() - 1
                item = row.getChild(itemIndex)
                if item <> invalid then
                    itemShowName = item.showName
                    if itemShowName = "" then itemShowName = item.title
                    if LCase(itemShowName) = target or LCase(item.title) = target then return item
                end if
            end for
        end if
    end for
    return invalid
end function

function findMediaItem(mediaId as String) as Dynamic
    if mediaId = "" or m.shelfContent = invalid then return invalid
    for rowIndex = 0 to m.shelfContent.getChildCount() - 1
        row = m.shelfContent.getChild(rowIndex)
        if row <> invalid then
            for itemIndex = 0 to row.getChildCount() - 1
                item = row.getChild(itemIndex)
                if item <> invalid and item.mediaId = mediaId then return item
            end for
        end if
    end for
    return invalid
end function

sub onPreviewError(event as Object)
    if m.previewLoader = invalid then return
    if event = invalid then return
    if not m.previewLoader.isSameNode(event.getRoSGNode()) then return
    m.previewLoader.unobserveField("payload")
    m.previewLoader.unobserveField("error")
    m.previewLoader = invalid
    m.previewLoading = false
    if m.cardTrailerItem <> invalid then
        finishCardTrailer()
    else if m.previewCandidate <> invalid then
        m.unavailablePreviews[m.previewCandidate.key] = true
        requestNextLibraryPreview()
    end if
end sub

sub onPreviewVideoState()
    state = m.previewVideo.state
    if state <> "finished" and state <> "error" then return
    if not m.previewPlaying then return
    m.previewPlaying = false
    m.previewVideo.visible = false
    m.previewVideo.content = invalid
    if m.previewCandidate <> invalid then
        if state = "finished" then
            m.lastCompletedPreview = m.previewCandidate.key
        else
            m.unavailablePreviews[m.previewCandidate.key] = true
        end if
        requestNextLibraryPreview()
    else if state = "error" then
        m.previewFailed = true
        print "[Orion Preview] Trailer failed; disabled until the next library load."
    else if not m.video.visible then
        requestHomePreview()
    end if
end sub

sub stopPreview()
    m.previewDelay.control = "stop"
    m.cardTrailerDelay.control = "stop"
    if m.previewLoader <> invalid then
        m.previewLoader.unobserveField("payload")
        m.previewLoader.unobserveField("error")
        m.previewLoader.control = "STOP"
        m.previewLoader = invalid
    end if
    m.previewLoading = false
    stopCardTrailer()
    m.previewCandidate = invalid
    m.previewPlaying = false
    m.previewHeroData = invalid
    m.previewPlayShowName = ""
    if m.previewVideo <> invalid then
        m.previewVideo.control = "stop"
        m.previewVideo.visible = false
        m.previewVideo.content = invalid
    end if
end sub

' Scroll every row through the screen instead of swapping all lower rows in
' one fixed position. The trailer remains stopped until row zero is restored.
sub setPageScrollPosition(rowIndex as Integer)
    wasScrolled = m.pageScrolled
    m.pageScrollIndex = rowIndex
    m.pageScrolled = rowIndex > 0
    m.scrollUniformBackground.visible = m.pageScrolled
    hideFocusPopup()

    if m.pageScrolled and not wasScrolled then
        m.scrollPreviewContent = invalid
        if m.previewPlaying and m.previewVideo <> invalid then
            m.scrollPreviewContent = m.previewVideo.content
        end if
        stopPreview()
    end if

    shelfOffset = 0
    targetY = 0
    if rowIndex > 0 then
        shelfOffset = (rowIndex - 1) * 260
        targetY = -360 - shelfOffset
    end if

    layoutShelves(shelfOffset)
    m.pageScrollAnimation.control = "stop"
    m.pageScrollInterpolator.keyValue = [m.pageContent.translation, [0, targetY]]
    m.pageScrollAnimation.control = "start"

    if not m.pageScrolled and wasScrolled then resumePreviewAtTop()
end sub

sub resetPageScroll()
    m.rowScrollTimer.control = "stop"
    m.rowScrollBusy = false
    m.pendingShelfStart = -1
    m.pendingScrollDirection = ""
    m.pageScrolled = false
    m.pageScrollIndex = 0
    m.scrollPreviewContent = invalid
    m.pageScrollAnimation.control = "stop"
    m.pageContent.translation = [0, 0]
    m.scrollUniformBackground.visible = false
    layoutShelves(0)
end sub

sub scrollToNextShelf()
    if m.rowScrollBusy or m.shelfContent = invalid then return
    nextRow = m.shelfStart + 1
    if m.shelfContent.getChild(nextRow) = invalid then
        requestNextHubPage()
        return
    end if

    if m.isHub then
        upcoming = m.shelfContent.getChild(nextRow)
        if upcoming.hasField("orionLibrary") then
            if upcoming.orionLibrary then
                hubType = m.currentSection
                title = sectionLabel(hubType)
                if hubType = "music" then title = "All Music"
                pushCurrentLocation()
                m.gridHubContent = m.shelfContent
                openGrid(hubType, title, 0, hubType)
                return
            end if
        end if
    end if

    m.rowScrollBusy = true
    m.pendingShelfStart = nextRow
    m.pendingScrollDirection = "down"
    m.scrollUniformBackground.visible = true
    if not m.pageScrolled then
        m.scrollPreviewContent = invalid
        if m.previewPlaying and m.previewVideo <> invalid then m.scrollPreviewContent = m.previewVideo.content
        stopPreview()
    end if
    m.pageScrolled = true
    m.pageScrollAnimation.control = "stop"
    m.pageScrollInterpolator.keyValue = [m.pageContent.translation, [0, -620]]
    m.pageScrollAnimation.control = "start"
    m.rowScrollTimer.control = "stop"
    m.rowScrollTimer.control = "start"
end sub

sub scrollToPreviousShelf()
    if m.rowScrollBusy or m.shelfStart <= 0 then return

    previousRow = m.shelfStart - 1
    m.rowScrollBusy = true
    m.pendingShelfStart = previousRow
    m.pendingScrollDirection = "up"
    m.shelfStart = previousRow
    renderShelfWindow()
    m.pageScrollAnimation.control = "stop"
    m.pageContent.translation = [0, -620]
    targetY = -360
    if previousRow = 0 then targetY = 0
    m.pageScrollInterpolator.keyValue = [[0, -620], [0, targetY]]
    m.pageScrollAnimation.control = "start"
    m.rowScrollTimer.control = "stop"
    m.rowScrollTimer.control = "start"
end sub

sub onRowScrollFinished()
    if not m.rowScrollBusy then return

    if m.pendingScrollDirection = "down" then
        m.shelfStart = m.pendingShelfStart
        renderShelfWindow()
        m.pageContent.translation = [0, -360]
    end if

    m.pageScrolled = m.shelfStart > 0
    m.pageScrollIndex = m.shelfStart
    m.scrollUniformBackground.visible = m.pageScrolled
    m.rowScrollBusy = false
    m.pendingShelfStart = -1
    m.pendingScrollDirection = ""
    updateScrollBar()
    m.shelf1.jumpToItem = 0
    focusLibraryShelf()
    if not m.pageScrolled then resumePreviewAtTop()
    scheduleCardTrailer()
end sub

sub resumePreviewAtTop()
    if m.lowMemory then return
    if m.video.visible then return
    if m.previewQueue.Count() > 0 then
        m.scrollPreviewContent = invalid
        scheduleLibraryPreview()
        return
    end if
    if m.scrollPreviewContent <> invalid then
        m.previewVideo.control = "stop"
        m.previewVideo.content = m.scrollPreviewContent
        m.previewVideo.visible = true
        m.previewPlaying = true
        m.scrollPreviewContent = invalid
        m.previewVideo.control = "play"
        return
    end if

    if m.currentView = "home" then requestHomePreview()
end sub

' Start from the selected music video and keep the remaining videos from the
' current Orion page as a real playback queue.  This is deliberately built
' from the same server-filtered list the viewer is browsing.
sub queueMusicVideoAutoplay(item as Object)
    m.musicVideoQueue = []
    m.musicVideoIndex = -1
    m.musicVideoStarting = false
    if item = invalid or item.section <> "musicVideos" then return
    source = m.shelfContent
    if m.gridActive and m.gridItems <> invalid then
        source = CreateObject("roSGNode", "ContentNode")
        source.appendChild(m.gridItems.clone(true))
    end if
    if source = invalid then return

    foundSelected = false
    for rowIndex = 0 to source.getChildCount() - 1
        row = source.getChild(rowIndex)
        if row = invalid then continue for
        for itemIndex = 0 to row.getChildCount() - 1
            candidate = row.getChild(itemIndex)
            if candidate = invalid then continue for
            if candidate.mediaId = item.mediaId then foundSelected = true
            if foundSelected and candidate.orionKind = "video" and candidate.section = "musicVideos" then
                m.musicVideoQueue.Push(candidate)
            end if
        end for
    end for
    if m.musicVideoQueue.Count() > 0 then m.musicVideoIndex = 0
end sub

function startNextMusicVideo() as Boolean
    if m.musicVideoQueue = invalid or m.musicVideoQueue.Count() = 0 then return false
    nextIndex = m.musicVideoIndex + 1
    if nextIndex >= m.musicVideoQueue.Count() then return false
    nextItem = m.musicVideoQueue[nextIndex]
    if nextItem = invalid or nextItem.mediaId = "" then return false
    m.musicVideoIndex = nextIndex
    m.musicVideoStarting = true
    m.pendingPlaybackTitle = nextItem.title
    m.status.text = "Preparing next music video: " + nextItem.title
    startVideoPlayback(nextItem)
    return true
end function

sub clearMusicVideoAutoplay()
    m.musicVideoQueue = []
    m.musicVideoIndex = -1
    m.musicVideoStarting = false
end sub

sub onLibraryLoaded(event as Dynamic)
    if m.loader = invalid then return
    if event <> invalid then
        if not m.loader.isSameNode(event.getRoSGNode()) then return
    end if
    if m.startupActive = true then
        m.startupPendingPayload = true
        return
    end if
    if m.loader.payload = "" then return
    payload = m.loader.payload
    ' A finished load is not a cancellation: keep a pending series/season link.
    pendingShow = m.deepLinkShow
    cancelLoader()
    m.deepLinkShow = pendingShow
    data = ParseJson(payload)
    if data = invalid then
        m.status.text = "Orion returned unreadable data."
        m.status.visible = true
        return
    end if
    print "[Orion Load] complete mode="; stringValue(data, "mode"); " section="; stringValue(data, "section")

    if data.mode <> "hubPage" then m.status.visible = false

    if data.mode = "profiles" then
        renderProfiles(data)
    else if data.mode = "login" then
        onLogin(data)
    else if data.mode = "loginHome" then
        onLoginHome(data)
    else if data.mode = "home" then
        renderHome(data)
    else if data.mode = "episodes" then
        renderEpisodes(data)
    else if data.mode = "browse" then
        renderBrowse(data)
    else if data.mode = "hub" then
        renderMediaHub(data)
    else if data.mode = "hubPage" then
        appendHubPage(data)
    else if data.mode = "queuePage" then
        appendMusicQueuePage(data)
    else if data.mode = "guide" then
        renderGuide(data)
    else if data.mode = "play" then
        beginHlsPlayback(data)
    else if data.mode = "search" then
        renderBrowse(data)
    end if
end sub

sub onLibraryError(event as Dynamic)
    if m.loader = invalid then return
    if event <> invalid then
        if not m.loader.isSameNode(event.getRoSGNode()) then return
    end if
    if m.startupActive = true then
        m.startupPendingError = true
        return
    end if
    if m.loader.error = "" then return
    failure = m.loader.error
    failedMode = m.loader.mode
    print "[Orion Load] error mode="; failedMode; " section="; m.loader.section; " message="; failure
    cancelLoader()
    if failedMode = "queuePage" then
        m.musicQueueLoading = false
        m.musicStatus.text = "Could not load next tracks. Select Next to retry."
    end if
    if failedMode = "channelPlay" and m.playbackGuideIndex >= 0 then
        restoreGuideFocus()
        if Instr(1, failure, "HTTP 401") = 0 then
            showPlaybackError(failure)
            return
        end if
    end if
    if m.resolvingDeepLink then
        m.resolvingDeepLink = false
        m.pendingDeepLink = invalid
        loadHome()
        return
    end if
    if m.gridActive and (failedMode = "episodes" or failedMode = "play" or failedMode = "channelPlay") then
        if failedMode = "episodes" and m.backStack.Count() > 0 then m.backStack.Pop()
        m.currentView = "grid"
        if Instr(1, failure, "HTTP 401") = 0 then
            focusGrid()
            showPlaybackError(failure)
            return
        end if
        closeGrid()
    end if
    wasStartingNextMusicVideo = m.musicVideoStarting
    m.status.text = failure
    m.status.visible = true
    m.serverLabel.text = "Error: " + failure
    ' Only an actual authorization response may discard the saved Roku session.
    ' Playback failures (503), a dead channel source, and timeouts must not
    ' send the user back to the password dialog.
    isAuthFailure = Instr(1, failure, "HTTP 401") > 0
    if failedMode = "login" then
        m.connectionLabel.text = "Sign-in failed. Select your profile to try again."
        focusLibraryShelf()
    else if isAuthFailure then
        m.connectionLabel.text = "Sign-in required — press * to reconnect"
        clearProfile()
        loadProfiles()
    else
        userName = "Orion"
        if m.currentUser <> invalid then userName = stringValue(m.currentUser, "name")
        m.connectionLabel.text = "Connected as " + userName
    end if
    if wasStartingNextMusicVideo then
        closeVideo()
    else if failedMode = "play" and not isAuthFailure then
        showPlaybackError(failure)
    end if
end sub

sub renderProfiles(data as Object)
    beginLaunchDialog()
    root = CreateObject("roSGNode", "ContentNode")
    row = createRow(root, "Choose Profile")
    for each user in data.users
        node = createNode(row)
        node.title = stringValue(user, "name")
        node.shortDescriptionLine1 = profileSubtitle(user)
        node.orionKind = "profile"
        node.userName = stringValue(user, "name")
        node.accentColor = "2563EB"
    end for
    setShelfContent(root)
    if data.users.Count() = 1 then
        m.status.text = "Signing in to your Orion profile..."
        m.connectionLabel.text = "Enter your Orion password once on this Roku"
        openPinDialog(stringValue(data.users[0], "name"))
        return
    end if
    m.status.text = "Select a profile • Press * for server settings"
    m.connectionLabel.text = "Connected — choose your profile"
    focusLibraryShelf()
end sub

sub onLogin(data as Object)
    if data.token = invalid then
        m.status.text = "Orion did not return a sign-in token."
        return
    end if
    if data.token = "" then
        m.status.text = "Orion did not return a sign-in token."
        return
    end if
    m.token = data.token
    saveSignInEmail()
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Write("userToken", m.token)
    registry.Flush()
    loadHome()
end sub

sub onLoginHome(data as Object)
    if data.token = invalid then
        m.status.text = "Orion did not return a sign-in token."
        return
    end if
    if data.token = "" then
        m.status.text = "Orion did not return a sign-in token."
        return
    end if
    m.token = data.token
    saveSignInEmail()
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Write("userToken", m.token)
    registry.Flush()
    renderHome(data)
end sub

sub renderHome(data as Object)
    setGuideVisible(false)
    root = CreateObject("roSGNode", "ContentNode")
    m.homeContent = root
    m.currentView = "home"
    m.currentSection = ""
    m.currentPage = 0
    m.isHub = false
    m.currentUser = data.user
    m.homeTrailers = true
    if data.trailerEnabled <> invalid then m.homeTrailers = data.trailerEnabled
    ' The server decides which Home rows exist, their titles and their order.
    for each rowData in data.rows
        addCatalogRow(root, rowData)
    end for
    setShelfContent(root)
    firstRow = root.getChild(0)
    if firstRow <> invalid and firstRow.getChildCount() > 0 then
        m.heroEyebrow.text = firstRow.title
        showHero(firstRow.getChild(0))
    else
        m.heroTitle.text = "Welcome back, " + stringValue(data.user, "name")
        m.heroMeta.text = "Your Orion media server"
        m.heroPoster.visible = false
        m.heroTile.visible = false
        m.sceneBackdrop.visible = false
    end if
    m.status.text = "Use the rows below to browse your Orion libraries • Press * for server settings"
    m.connectionLabel.text = "Connected as " + stringValue(data.user, "name")
    focusLibraryShelf()
    if m.launchDialog then
        m.top.signalBeacon("AppDialogComplete")
        m.launchDialog = false
    end if
    if not m.launchComplete then
        m.top.signalBeacon("AppLaunchComplete")
        m.launchComplete = true
    end if
    if m.pendingDeepLink <> invalid then
        resolveDeepLink()
    else
        requestHomePreview()
    end if
end sub

sub renderBrowse(data as Object)
    setGuideVisible(false)
    root = CreateObject("roSGNode", "ContentNode")
    addItemsInRows(root, sectionLabel(data.section), data.items, data.section)
    if (data.page + 1) * data.limit < data.total then
        row = createRow(root, "More")
        addMoreItem(row, data.section, data.page + 1)
    end if
    setShelfContent(root)
    m.currentView = "browse"
    m.currentSection = data.section
    m.currentPage = data.page
    setLibraryPreviewQueue(data.section, data.items)
    m.status.text = "Back returns to your Orion home"
    focusLibraryShelf()
end sub

sub renderMediaHub(data as Object)
    stopPreview()
    setGuideVisible(false)
    root = CreateObject("roSGNode", "ContentNode")
    mediaType = stringValue(data, "section")
    if mediaType = "" then mediaType = stringValue(data, "mediaType")
    label = "Movies"
    section = "movies"
    categorySection = "genres:movies"
    if mediaType = "tvShows" then
        label = "TV Shows"
        section = "tvShows"
        categorySection = "genres:tvShows"
    else if mediaType = "music" then
        label = "Music"
        section = "music"
        categorySection = "genres:music"
    else if mediaType = "musicVideos" then
        label = "Music Videos"
        section = "musicVideos"
        categorySection = ""
    end if
    m.currentView = "browse"
    m.currentSection = mediaType
    m.currentPage = 0
    m.isHub = true

    if mediaType = "movies" or mediaType = "tvShows" then
        addHubResultRow(root, "Collections", data.collections, "collection", "collections:" + mediaType, "0F766E")
        addHubResultRow(root, "Networks", data.networks, "network", "networks:" + mediaType, "1F5EDB")
        addHubResultRow(root, "Categories", data.categories, "genre", categorySection, "7C3AED")
    else
        categories = data.categories
        if categories = invalid then categories = []
        if categories.Count() > 0 then
            categoryLabel = "Categories"
            if mediaType = "music" then categoryLabel = "Genres"
            addHubResultRow(root, categoryLabel, categories, "genre", categorySection, "7C3AED")
        else
            categoryRow = createRow(root, "Browse " + label)
            addHubCard(categoryRow, "All " + label, section, "1F5EDB")
        end if
    end if

    items = data.items
    if items = invalid then items = []
    libraryLabel = label
    if mediaType = "music" then libraryLabel = "All Music"
    addFullLibraryRows(root, libraryLabel, items, section, 0)
    m.hubLoaded = items.Count()
    m.hubTotal = data.total
    m.hubNextPage = 1
    m.hubLoading = false
    print "[Orion Hub] type="; mediaType; " loaded="; m.hubLoaded; " total="; m.hubTotal
    setShelfContent(root)

    m.hubFeatureItem = invalid
    if items.Count() > 0 then
        featureRoot = CreateObject("roSGNode", "ContentNode")
        featureRow = createRow(featureRoot, "Featured")
        addItem(featureRow, items[0], stringValue(items[0], "kind"), section)
        m.hubFeatureItem = featureRow.getChild(0)
        m.heroEyebrow.text = "FEATURED " + UCase(label)
        showHero(m.hubFeatureItem)
    else
        m.heroEyebrow.text = UCase(label)
        m.heroTitle.text = label
        m.heroMeta.text = "Browse your Orion " + LCase(label) + " library"
    end if
    if mediaType = "movies" or mediaType = "tvShows" then
        m.status.text = "Browse collections, networks, categories and the full library"
    else
        m.status.text = "Browse " + LCase(label)
    end if
    setLibraryPreviewQueue(section, items)
    focusLibraryShelf()
end sub

sub addFullLibraryRows(root as Object, label as String, items as Object, section as String, startAt as Integer)
    if items = invalid or items.Count() = 0 then
        if startAt = 0 then
            row = createRow(root, label)
            addHubCard(row, "Browse All " + label, section, "1F5EDB")
        end if
        return
    end if

    rowSize = 10
    startIndex = 0
    while startIndex < items.Count()
        endIndex = startIndex + rowSize - 1
        if endIndex >= items.Count() then endIndex = items.Count() - 1
        rowLabel = label
        displayStart = startAt + startIndex + 1
        displayEnd = startAt + endIndex + 1
        if startAt + startIndex > 0 then rowLabel = label + " " + displayStart.ToStr() + "-" + displayEnd.ToStr()
        row = createRow(root, rowLabel)
        row.orionLibrary = true
        for itemIndex = startIndex to endIndex
            item = items[itemIndex]
            addItem(row, item, stringValue(item, "kind"), section)
        end for
        startIndex = endIndex + 1
    end while
end sub

sub requestNextHubPage()
    if not m.isHub or m.hubLoading or m.hubLoaded >= m.hubTotal then return
    if m.loader <> invalid then return
    m.status.text = "Loading more " + sectionLabel(m.currentSection) + "..."
    m.status.visible = true
    startLoader("hubPage", m.currentSection, m.hubNextPage, "", "", "")
    ' startLoader cancels its predecessor and clears hubLoading; set it last.
    m.hubLoading = true
end sub

sub appendHubPage(data as Object)
    if not m.isHub or stringValue(data, "section") <> m.currentSection then return
    if data.page <> m.hubNextPage then return
    items = data.items
    if items = invalid or items.Count() = 0 then
        m.hubTotal = m.hubLoaded
        m.status.text = "End of " + sectionLabel(m.currentSection)
        return
    end if
    label = sectionLabel(m.currentSection)
    if m.currentSection = "music" then label = "All Music"
    addFullLibraryRows(m.shelfContent, label, items, m.currentSection, m.hubLoaded)
    m.hubLoaded = m.hubLoaded + items.Count()
    m.hubTotal = data.total
    m.hubNextPage = m.hubNextPage + 1
    m.status.visible = false
    updateScrollBar()
    scrollToNextShelf()
end sub

sub addHubResultRow(root as Object, label as String, items as Dynamic, fallbackKind as String, fallbackSection as String, color as String)
    row = createRow(root, label)
    shown = 0
    if items <> invalid then
        for each item in items
            kind = stringValue(item, "kind")
            if kind = "" then kind = fallbackKind
            addItem(row, item, kind, fallbackSection)
            shown = shown + 1
        end for
    end if
    if shown = 0 then addHubCard(row, "Browse " + label, fallbackSection, color)
end sub

sub addHubCard(row as Object, title as String, section as String, color as String)
    node = createNode(row)
    node.title = title
    node.shortDescriptionLine1 = "Browse all"
    node.orionKind = "section"
    node.section = section
    node.accentColor = color
end sub

sub renderEpisodes(data as Object)
    setGuideVisible(false)
    root = CreateObject("roSGNode", "ContentNode")
    addItemsInRows(root, stringValue(data, "title"), data.items, "tvShows")
    setShelfContent(root)
    m.currentView = "episodes"
    m.currentShowName = stringValue(data, "title")
    m.isHub = false
    m.status.text = "Select an episode to play • Back returns to your Orion home"
    focusLibraryShelf()
    finishDeepLinkShow(data)
end sub

sub renderGuide(data as Object)
    root = CreateObject("roSGNode", "ContentNode")
    for each channel in data.channels
        node = root.createChild("ContentNode")
        node.addFields({ orionKind: "channel", mediaId: "" })
        node.orionKind = "channel"
        node.mediaId = stringValue(channel, "id")
        number = stringValue(channel, "number")
        packedTitle = stringValue(channel, "title")
        parts = packedTitle.Split("||")
        name = packedTitle
        guideJson = "[]"
        logoUrl = ""
        if parts.Count() > 0 then name = parts[0]
        if parts.Count() > 1 then guideJson = parts[1]
        if parts.Count() > 2 then logoUrl = parts[2]
        if number <> "" then name = number + "  " + name
        node.title = name
        node.shortDescriptionLine1 = guideJson
        node.shortDescriptionLine2 = ""
        node.hdPosterUrl = imageUrl(logoUrl)
    end for
    m.guideContent = root
    m.guideGrid.content = root
    m.currentView = "guide"
    m.guideTitle.text = "LIVE TV GUIDE"
    slots = guideTimeSlots()
    for index = 0 to m.guideTimeHeaders.Count() - 1
        m.guideTimeHeaders[index].text = slots.labels[index]
    end for
    details = stringValue(data, "guideDetails")
    m.guideMeta.text = countText(data.total) + " channels • " + slots.updated
    hideNavigationMenu(false)
    setGuideVisible(true)
    m.guideNow = {}
    if data.nowById <> invalid then m.guideNow = data.nowById
    showGuidePanel(0)
    m.status.text = ""
    m.status.visible = false
    m.guideGrid.setFocus(true)
end sub

sub onGuideFocused(event as Object)
    showGuidePanel(event.getData())
end sub

' The picture, name and description of what the highlighted channel is playing right now.
sub showGuidePanel(index as Integer)
    if m.guideContent = invalid then return
    row = m.guideContent.getChild(index)
    if row = invalid then return
    m.guidePanelChannel.text = row.title
    m.guidePanelTitle.text = ""
    m.guidePanelWhen.text = ""
    m.guidePanelText.text = ""
    m.guidePanelProgress.width = 0
    picture = row.hdPosterUrl
    info = m.guideNow[row.mediaId]
    if info <> invalid then
        m.guidePanelTitle.text = info.title
        m.guidePanelText.text = info.desc
        if info.icon <> "" then picture = imageUrl(info.icon)
        line = ""
        if info.season <> "" and info.episode <> "" then line = "Season " + info.season + ", episode " + info.episode + "   "
        if info.start > 0 and info.finish > info.start then
            line = line + guideClock(info.start) + " to " + guideClock(info.finish)
            clock = CreateObject("roDateTime")
            done = clock.AsSeconds() - info.start
            if done < 0 then done = 0
            if done > info.finish - info.start then done = info.finish - info.start
            m.guidePanelProgress.width = Int(420 * done / (info.finish - info.start))
        end if
        m.guidePanelWhen.text = line
    end if
    m.guidePanelPoster.uri = picture
end sub

function guideClock(seconds as Integer) as String
    stamp = CreateObject("roDateTime")
    stamp.FromSeconds(seconds)
    stamp.ToLocalTime()
    return formatGuideTime(stamp.GetHours(), stamp.GetMinutes())
end function

function guideTimeSlots() as Object
    clock = CreateObject("roDateTime")
    clock.ToLocalTime()
    hour = clock.GetHours()
    minute = clock.GetMinutes()
    slotMinute = Int(minute / 30) * 30
    current = formatGuideTime(hour, slotMinute)
    return {
        labels: [
            formatGuideSlot(hour, slotMinute, 0)
            formatGuideSlot(hour, slotMinute, 30)
            formatGuideSlot(hour, slotMinute, 60)
            formatGuideSlot(hour, slotMinute, 90)
        ]
        updated: "Updated " + formatGuideTime(hour, minute)
    }
end function

function formatGuideSlot(hour as Integer, minute as Integer, addMinutes as Integer) as String
    total = (hour * 60) + minute + addMinutes
    total = total Mod 1440
    return formatGuideTime(Int(total / 60), total Mod 60)
end function

function formatGuideTime(hour as Integer, minute as Integer) as String
    displayHour = hour Mod 12
    if displayHour = 0 then displayHour = 12
    suffix = "AM"
    if hour >= 12 then suffix = "PM"
    minutes = minute.ToStr()
    if minute < 10 then minutes = "0" + minutes
    return displayHour.ToStr() + ":" + minutes + " " + suffix
end function

sub setGuideVisible(isVisible as Boolean)
    if isVisible then closeGrid()
    m.guideBackground.visible = isVisible
    m.guideTitle.visible = false
    m.guideMeta.visible = false
    m.guidePanel.visible = isVisible
    m.guideChannelHeader.visible = isVisible
    for each header in m.guideTimeHeaders
        header.visible = isVisible
    end for
    m.guideGrid.visible = isVisible
    if isVisible then
        m.pageScrollTrack.visible = false
        m.pageScrollThumb.visible = false
    else
        m.playbackGuideIndex = -1
        m.guideGrid.content = invalid
        m.guideContent = invalid
        updateScrollBar()
    end if
end sub

sub addProfileRow(root as Object, user as Object)
    if user = invalid then return
    row = createRow(root, "Profile")
    node = createNode(row)
    node.title = stringValue(user, "name")
    node.shortDescriptionLine1 = "Switch profile"
    node.orionKind = "switchProfile"
    node.accentColor = "2563EB"
end sub

sub addNavigationRow(root as Object)
    row = createRow(root, "Libraries")
    entries = [
        { title: "All Movies", section: "movies", color: "1F5EDB" }
        { title: "All TV Shows", section: "tvShows", color: "7936B5" }
        { title: "All Music", section: "music", color: "B45309" }
        { title: "All Music Videos", section: "musicVideos", color: "BD3B72" }
        { title: "All Collections", section: "collections", color: "0F766E" }
        { title: "Movie Categories", section: "genres:movies", color: "7C3AED" }
        { title: "TV Categories", section: "genres:tvShows", color: "7C3AED" }
        { title: "Music Categories", section: "genres:music", color: "7C3AED" }
        { title: "Live TV", section: "iptv", color: "0F766E" }
        { title: "Orion Channels", section: "channels", color: "0B68B8" }
        { title: "Server Themes", section: "themes", color: "6D28D9" }
    ]
    for each entry in entries
        node = createNode(row)
        node.title = entry.title
        node.shortDescriptionLine1 = "Browse all"
        node.orionKind = "section"
        node.section = entry.section
        node.accentColor = entry.color
    end for
end sub

sub addCatalogRow(root as Object, rowData as Object)
    items = rowData.items
    if items = invalid then return
    if items.Count() = 0 then return
    row = createRow(root, stringValue(rowData, "title"))
    wide = stringValue(rowData, "id") = "continueWatching"
    row.orionWide = wide
    shown = 0
    for each item in items
        if shown >= 48 then exit for
        addItem(row, item, stringValue(item, "kind"), stringValue(item, "section"))
        if wide then row.getChild(row.getChildCount() - 1).orionWide = true
        shown = shown + 1
    end for
    section = stringValue(rowData, "section")
    if section <> "" then addBrowseAllItem(row, section)
end sub

sub addMediaRow(root as Object, label as String, items as Object, kind as String, section as String)
    if items = invalid then return
    if items.Count() = 0 then return
    row = createRow(root, label)
    shown = 0
    for each item in items
        if shown >= 12 then exit for
        addItem(row, item, kind, section)
        shown = shown + 1
    end for
    addBrowseAllItem(row, section)
end sub

sub addItemsInRows(root as Object, label as String, items as Object, section as String)
    if items = invalid then return
    row = invalid
    index = 0
    for each item in items
        if index mod 12 = 0 then
            rowLabel = label
            if index > 0 then rowLabel = label + " · " + (index + 1).ToStr()
            row = createRow(root, rowLabel)
        end if
        addItem(row, item, stringValue(item, "kind"), section)
        index = index + 1
    end for
end sub

sub addItem(row as Object, item as Object, kind as String, section as String)
    node = createNode(row)
    node.orionKind = kind
    node.section = section
    if stringValue(item, "section") <> "" then node.section = stringValue(item, "section")
    node.mediaId = stringValue(item, "id")
    node.title = itemTitle(item, kind)
    node.shortDescriptionLine1 = itemSubtitle(item, kind)
    node.orionDescription = itemDescription(item)
    node.hdPosterUrl = imageUrl(stringValue(item, "thumbnail"))
    node.showName = stringValue(item, "showName")
    backdrop = stringValue(item, "backdrop")
    ' Only web or Orion addresses can be loaded by the Roku.
    if Left(backdrop, 4) = "http" or Left(backdrop, 5) = "/api/" then node.orionBackdrop = imageUrl(backdrop)
    node.orionRating = stringValue(item, "rating")
    node.orionProgress = intValue(item, "progress")
    node.musicAlbum = stringValue(item, "album")
    if kind = "theme" then
        node.accentColor = themeColor(item, "--accent", "6D28D9")
        node.backgroundColor = themeColor(item, "--bg-primary", "080D1A")
        node.cardColor = themeColor(item, "--bg-card", "171D33")
        node.textColor = themeColor(item, "--text-primary", "F9FAFB")
        node.mutedColor = themeColor(item, "--text-secondary", "9CA3AF")
    else if stringValue(item, "accentColor") <> "" then
        node.accentColor = stringValue(item, "accentColor")
    else if kind = "channel" then
        node.accentColor = "0B68B8"
    else if kind = "iptv" then
        node.accentColor = "0F766E"
    else if kind = "collection" then
        node.accentColor = "0F766E"
    else if kind = "genre" then
        node.accentColor = "7C3AED"
    else if kind = "network" then
        node.accentColor = "000000"
    end if
end sub

sub addBrowseAllItem(row as Object, section as String)
    node = createNode(row)
    node.title = "Browse All"
    node.shortDescriptionLine1 = sectionLabel(section)
    node.orionKind = "section"
    node.section = section
    node.accentColor = "334155"
end sub

sub addMoreItem(row as Object, section as String, page as Integer)
    node = createNode(row)
    node.title = "Next Page"
    node.shortDescriptionLine1 = "More " + sectionLabel(section)
    node.orionKind = "more"
    node.section = section
    node.page = page
    node.accentColor = "334155"
end sub

function createNode(row as Object) as Object
    node = row.createChild("ContentNode")
    node.addFields({
        orionKind: ""
        mediaId: ""
        showName: ""
        userName: ""
        section: ""
        page: 0
        accentColor: ""
        backgroundColor: ""
        cardColor: ""
        textColor: ""
        mutedColor: ""
        orionDescription: ""
        orionBackdrop: ""
        orionRating: ""
        orionProgress: 0
        orionWide: false
        musicAlbum: ""
    })
    return node
end function

function createRow(root as Object, label as String) as Object
    row = root.createChild("ContentNode")
    row.addFields({ orionWide: false, orionLibrary: false })
    row.title = label
    return row
end function

sub activateItem(item as Object)
    if item = invalid then return

    kind = item.orionKind
    if kind = "profile" then
        openPinDialog(item.userName)
    else if kind = "switchProfile" then
        clearProfile()
        loadProfiles()
    else if kind = "section" or kind = "collection" or kind = "genre" or kind = "network" then
        pushCurrentLocation()
        loadBrowse(item.section, 0)
    else if kind = "more" then
        pushCurrentLocation()
        loadBrowse(item.section, item.page)
    else if kind = "show" then
        pushCurrentLocation()
        loadEpisodes(item.showName)
    else if kind = "movie" or kind = "episode" then
        clearMusicVideoAutoplay()
        startVideoPlayback(item)
    else if kind = "theme" then
        applyTheme(item)
    else if kind = "music" then
        startMusicQueue(item)
    else if kind = "iptv" then
        clearMusicVideoAutoplay()
        startPlayback(item, appendToken(normalizeServer(m.top.serverUrl) + "/api/roku/iptv/" + item.mediaId + "?quality=720p"), "hls")
    else if kind = "channel" then
        clearMusicVideoAutoplay()
        startChannelPlayback(item)
    else if kind = "video" then
        queueMusicVideoAutoplay(item)
        startVideoPlayback(item)
    end if
end sub

sub onShelf1Selected()
    activateItem(shelfItem(0, m.shelf1.itemSelected))
end sub

function rowMetrics(row as Dynamic) as Object
    wide = false
    if row <> invalid then
        if row.hasField("orionWide") then wide = row.orionWide
    end if
    if wide then return { width: 236, height: 133, pitch: 250, columns: 4 }
    return { width: 128, height: 192, pitch: 142, columns: 8 }
end function

' Size both visible rows and place the lower one under the upper one.
sub layoutShelves(offset as Integer)
    top = invalid
    bottom = invalid
    if m.shelfContent <> invalid then
        top = m.shelfContent.getChild(m.shelfStart)
        bottom = m.shelfContent.getChild(m.shelfStart + 1)
    end if
    first = rowMetrics(top)
    second = rowMetrics(bottom)
    m.shelf1.itemSize = [first.width, first.height]
    m.shelf2.itemSize = [second.width, second.height]
    m.shelf1Label.translation = [56, 398 + offset]
    m.shelf1.translation = [56, 430 + offset]
    m.shelf2Label.translation = [56, 430 + first.height + 23 + offset]
    m.shelf2.translation = [56, 430 + first.height + 53 + offset]
    m.top.findNode("focusTop").width = first.width + 8
    m.top.findNode("focusBottom").width = first.width + 8
    m.top.findNode("focusBottom").translation = [0, first.height + 5]
    m.top.findNode("focusLeft").height = first.height + 8
    m.top.findNode("focusRight").height = first.height + 8
    m.top.findNode("focusRight").translation = [first.width + 5, 0]
end sub

sub focusLibraryShelf()
    if m.gridActive then
        focusGrid()
        return
    end if
    m.navActive = false
    m.manualShelfFocus = true
    m.manualItemIndex = 0
    m.shelfWindowStart = 0
    renderActiveShelfWindow()
    m.shelf1.jumpToItem = 0
    m.manualFocusBorder.translation = [52, 426]
    m.manualFocusBorder.visible = true
    renderNavSelection()
    updateManualShelfItem()
    m.top.setFocus(true)
    scheduleLibraryPreview()
end sub

sub updateManualShelfItem()
    if not m.manualShelfFocus then return
    row = m.shelfContent.getChild(m.shelfStart)
    if row = invalid or row.getChildCount() = 0 then return
    if m.manualItemIndex < 0 then m.manualItemIndex = 0
    if m.manualItemIndex >= row.getChildCount() then m.manualItemIndex = row.getChildCount() - 1
    ' MarkupGrid wraps after ten columns; keep a horizontal window instead.
    previousStart = m.shelfWindowStart
    if m.manualItemIndex < m.shelfWindowStart then m.shelfWindowStart = m.manualItemIndex
    metrics = rowMetrics(row)
    if m.manualItemIndex >= m.shelfWindowStart + metrics.columns then m.shelfWindowStart = m.manualItemIndex - metrics.columns + 1
    if previousStart <> m.shelfWindowStart then renderActiveShelfWindow()
    visibleColumn = m.manualItemIndex - m.shelfWindowStart
    m.shelf1.jumpToItem = visibleColumn
    m.manualFocusBorder.translation = [52 + (visibleColumn * metrics.pitch), 426]
    item = row.getChild(m.manualItemIndex)
    ' Artwork tiles own their expanding/retracting focus border.
    m.manualFocusBorder.visible = item.hdPosterUrl = ""
    m.heroEyebrow.text = row.title
    showHero(item)
    if not m.pageScrolled and (item.orionKind = "show" or item.orionKind = "movie" or item.orionKind = "video") then
        for index = 0 to m.previewQueue.Count() - 1
            if m.previewQueue[index].id = item.mediaId then
                m.previewIndex = index
                exit for
            end if
        end for
    end if
end sub

sub onShelf2Selected()
    activateItem(shelfItem(1, m.shelf2.itemSelected))
end sub

sub onGuideSelected(event as Object)
    if m.guideContent = invalid or not m.guideGrid.hasFocus() or m.video.visible then return
    index = event.getData()
    item = m.guideContent.getChild(index)
    if item = invalid then return
    m.playbackGuideIndex = index
    startChannelPlayback(item)
end sub

sub startChannelPlayback(item as Object)
    stopPreview()
    clearMusicVideoAutoplay()
    if item.mediaId = "" then
        restoreGuideFocus()
        showPlaybackError("This channel is missing its Orion id.")
        return
    end if
    m.pendingPlaybackTitle = item.title
    m.status.text = "Preparing " + item.title + "..."
    cancelLoader()
    m.loader = CreateObject("roSGNode", "OrionLoadTask")
    m.loader.serverUrl = normalizeServer(m.top.serverUrl)
    m.loader.mode = "channelPlay"
    m.loader.mediaId = item.mediaId
    m.loader.token = m.token
    m.loader.observeField("payload", "onLibraryLoaded")
    m.loader.observeField("error", "onLibraryError")
    m.loader.control = "RUN"
end sub

sub onShelf1Focused()
    m.activeShelf = 0
    item = shelfItem(0, m.shelf1.itemFocused)
    if not m.previewPlaying then
        m.heroEyebrow.text = m.shelf1Label.text
        showHero(item)
    end if
    hideFocusPopup()
end sub

sub onShelf2Focused()
    if not m.shelf2.hasFocus() then return
    m.activeShelf = 1
    item = shelfItem(1, m.shelf2.itemFocused)
    if not m.previewPlaying then
        m.heroEyebrow.text = m.shelf2Label.text
        showHero(item)
    end if
    hideFocusPopup()
end sub

sub showFocusPopup(item as Object, index as Dynamic)
    if item = invalid or index = invalid then
        hideFocusPopup()
        return
    end if
    x = 56 + (index * 142)
    if x > 904 then x = 904
    m.focusPopup.translation = [x, 300]
    m.focusPopupPoster.uri = posterUri(item.hdPosterUrl)
    m.focusPopupPoster.visible = posterUri(item.hdPosterUrl) <> ""
    m.focusPopupTitle.text = item.title
    m.focusPopupMeta.text = item.shortDescriptionLine1
    description = item.orionDescription
    if description = "" then description = item.shortDescriptionLine1
    m.focusPopupDetails.text = description
    m.focusPopup.visible = true
    m.focusPopupTimer.control = "stop"
    m.focusPopupTimer.control = "start"
end sub

sub hideFocusPopup()
    if m.focusPopup <> invalid then m.focusPopup.visible = false
    if m.focusPopupPoster <> invalid then m.focusPopupPoster.uri = ""
    if m.focusPopupTimer <> invalid then m.focusPopupTimer.control = "stop"
end sub

function focusedTrailerItem() as Dynamic
    if m.gridActive then
        if m.gridRailActive or m.lowMemory or m.video.visible or m.loader <> invalid then return invalid
        if m.settingsPage.visible or m.top.dialog <> invalid then return invalid
        return trailerCandidate(gridCurrentItem())
    end if
    if m.currentView <> "home" and m.currentView <> "browse" then return invalid
    if not m.manualShelfFocus or m.rowScrollBusy or m.lowMemory or m.video.visible then return invalid
    if m.settingsPage.visible or m.top.dialog <> invalid or m.shelfContent = invalid then return invalid
    if m.loader <> invalid and m.loader.mode <> "hubPage" then return invalid
    row = m.shelfContent.getChild(m.shelfStart)
    if row = invalid then return invalid
    return trailerCandidate(row.getChild(m.manualItemIndex))
end function

function trailerCandidate(item as Dynamic) as Dynamic
    if item = invalid then return invalid
    if item.orionKind = "show" and (item.showName <> "" or item.title <> "") then return item
    if item.mediaId = "" then return invalid
    if item.orionKind = "movie" then return item
    if item.orionKind = "video" then
        section = item.section
        if section = "movies" or Left(section, 13) = "genre:movies:" or Left(section, 15) = "network:movies:" then return item
    end if
    return invalid
end function

sub scheduleCardTrailer()
    m.cardTrailerDelay.control = "stop"
    if focusedTrailerItem() <> invalid then m.cardTrailerDelay.control = "start"
end sub

sub onCardTrailerDelay()
    item = focusedTrailerItem()
    if item = invalid then return
    stopPreview()
    m.cardTrailerItem = item
    showName = ""
    if item.orionKind = "show" then
        showName = item.showName
        if showName = "" then showName = item.title
    end if
    startPreviewLoader("libraryPreview", showName, item.mediaId)
end sub

sub playCardTrailer(url as String)
    item = focusedTrailerItem()
    if url = "" or item = invalid or not m.cardTrailerItem.isSameNode(item) then
        finishCardTrailer()
        return
    end if
    if m.gridActive then
        column = m.gridIndex mod 10
        cardX = 56 + column * 114
        cardY = 72 + (Int(m.gridIndex / 10) - m.gridTopRow) * 162
        cardWidth = 102
        cardHeight = 154
    else
        column = m.manualItemIndex - m.shelfWindowStart
        metrics = rowMetrics(m.shelfContent.getChild(m.shelfStart))
        cardX = 56 + column * metrics.pitch
        cardY = m.shelf1.translation[1] + m.pageContent.translation[1]
        cardWidth = metrics.width
        cardHeight = metrics.height
    end if
    showFocusPopup(item, column)
    m.focusPopupTimer.control = "stop"
    ' The pop-up opens over the selected card, centred on it and kept on screen.
    x = cardX + Int(cardWidth / 2) - 160
    if x > 948 then x = 948
    if x < 12 then x = 12
    y = cardY + Int(cardHeight / 2) - 146
    if y > 416 then y = 416
    if y < 12 then y = 12
    m.focusPopup.translation = [x, y]

    content = CreateObject("roSGNode", "ContentNode")
    content.title = item.title
    content.url = url
    content.streamFormat = "mp4"
    m.cardTrailerVideo.content = content
    m.cardTrailerVideo.visible = true
    m.cardTrailerVideo.control = "play"
end sub

sub onCardTrailerState()
    if m.cardTrailerItem = invalid then return
    state = m.cardTrailerVideo.state
    if state = "playing" then
        m.focusPopupPoster.visible = false
    else if state = "finished" then
        item = m.cardTrailerItem
        m.lastCompletedPreview = item.mediaId
        if item.orionKind = "show" then
            m.lastCompletedPreview = item.showName
            if m.lastCompletedPreview = "" then m.lastCompletedPreview = item.title
        end if
        finishCardTrailer()
    else if state = "error" then
        finishCardTrailer()
    end if
end sub

sub stopCardTrailer()
    if m.cardTrailerItem = invalid then return
    m.cardTrailerItem = invalid
    m.cardTrailerVideo.control = "stop"
    m.cardTrailerVideo.visible = false
    m.cardTrailerVideo.content = invalid
    hideFocusPopup()
end sub

sub finishCardTrailer()
    stopCardTrailer()
    if m.currentView = "home" then
        requestHomePreview()
    else
        scheduleLibraryPreview()
    end if
end sub

sub onFocusPopupTimeout()
    hideFocusPopup()
end sub

sub showHero(item as Object)
    if item = invalid then return
    if showMusicHero(item) then
        m.heroPoster.visible = false
        return
    end if
    m.heroTitle.text = item.title
    meta = item.shortDescriptionLine1
    rating = posterUri(item.orionRating)
    if rating <> "" then
        if meta <> "" then meta = meta + "  •  "
        meta = meta + rating
    end if
    description = posterUri(item.orionDescription)
    if description <> "" and description <> item.shortDescriptionLine1 then meta = meta + Chr(10) + description
    m.heroMeta.text = meta
    ' Portrait art must never be stretched across the featured area.
    backdrop = posterUri(item.orionBackdrop)
    if m.heroPoster.uri <> backdrop then m.heroPoster.uri = backdrop
    m.heroPoster.visible = backdrop <> ""
    m.heroTile.visible = false
    m.heroTile.uri = ""
    m.sceneBackdrop.visible = false
end sub
function shelfItem(slot as Integer, position as Dynamic) as Dynamic
    if m.shelfContent = invalid then return invalid
    if position = invalid then return invalid
    row = m.shelfContent.getChild(m.shelfStart + slot)
    if row = invalid then return invalid
    if slot = 0 then position = position + m.shelfWindowStart
    return row.getChild(position)
end function

sub setShelfContent(root as Object)
    closeGrid()
    hideFocusPopup()
    m.cardTrailerDelay.control = "stop"
    m.shelfContent = root
    m.previewQueue = []
    m.previewIndex = 0
    m.unavailablePreviews = {}
    m.lastCompletedPreview = ""
    m.status.visible = false
    m.shelfStart = 0
    m.activeShelf = 0
    resetPageScroll()
    renderShelfWindow()
end sub

sub renderShelfWindow()
    if m.shelfContent = invalid then return
    first = m.shelfContent.getChild(m.shelfStart)
    second = m.shelfContent.getChild(m.shelfStart + 1)
    m.shelfWindowStart = 0
    layoutShelves(0)
    renderActiveShelfWindow()
    m.shelf1.jumpToItem = 0
    m.shelf1Label.text = ""
    if first <> invalid then m.shelf1Label.text = first.title
    m.shelf2.content = shelfWindowContent(second, 0)
    m.shelf2Label.text = ""
    m.shelf2.visible = second <> invalid
    m.shelf2Label.visible = second <> invalid
    if second <> invalid then m.shelf2Label.text = second.title
    updateScrollBar()
end sub

' Clone display nodes so the complete row retains its children and indexes.
function shelfWindowContent(row as Dynamic, startIndex as Integer) as Dynamic
    if row = invalid then return invalid
    window = CreateObject("roSGNode", "ContentNode")
    window.title = row.title
    lastIndex = startIndex + rowMetrics(row).columns
    if lastIndex >= row.getChildCount() then lastIndex = row.getChildCount() - 1
    for itemIndex = startIndex to lastIndex
        window.appendChild(row.getChild(itemIndex).clone(false))
    end for
    return window
end function

sub renderActiveShelfWindow()
    if m.shelfContent = invalid then return
    row = m.shelfContent.getChild(m.shelfStart)
    m.shelf1.content = shelfWindowContent(row, m.shelfWindowStart)
end sub

sub updateScrollBar()
    if m.pageScrollTrack = invalid or m.pageScrollThumb = invalid then return
    if m.shelfContent = invalid then
        m.pageScrollTrack.visible = false
        m.pageScrollThumb.visible = false
        return
    end if

    totalRows = m.shelfContent.getChildCount()
    visible = totalRows > 1
    m.pageScrollTrack.visible = visible
    m.pageScrollThumb.visible = visible
    if not visible then return

    trackHeight = 560
    visibleRows = 2
    if visibleRows > totalRows then visibleRows = totalRows
    thumbHeight = Int((trackHeight * visibleRows) / totalRows)
    if thumbHeight < 60 then thumbHeight = 60
    if thumbHeight > trackHeight then thumbHeight = trackHeight

    maxIndex = totalRows - 1
    maxTravel = trackHeight - thumbHeight
    thumbY = 92
    if maxIndex > 0 then thumbY = thumbY + Int((maxTravel * m.shelfStart) / maxIndex)
    m.pageScrollThumb.height = thumbHeight
    m.pageScrollThumb.translation = [1267, thumbY]
end sub

sub beginHlsPlayback(data as Object)
    m.resolvingDeepLink = false
    if data.url = invalid then
        m.status.text = "Orion did not return a video URL."
        return
    end if
    if data.url = "" then
        m.status.text = "Orion did not return a video URL."
        return
    end if
    content = CreateObject("roSGNode", "ContentNode")
    content.title = m.pendingPlaybackTitle
    content.url = data.url
    content.streamFormat = "hls"
    ' The Video node performs its own playlist AND segment HTTP requests.
    ' API task headers do not carry over, nor does a playlist query token
    ' automatically propagate to relative segment URLs.
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    content.live = data.live = true
    base = normalizeServer(m.top.serverUrl)
    if Left(data.url, Len(base) + 1) = base + "/" and m.token <> "" then
        if Instr(1, data.url, "?token=") = 0 and Instr(1, data.url, "&token=") = 0 then
            content.url = appendToken(data.url)
        end if
        content.HttpHeaders = ["Authorization: Bearer " + m.token]
    end if
    m.status.text = "Starting " + m.pendingPlaybackTitle + "..."
    m.video.content = content
    m.video.visible = true
    m.video.control = "play"
    m.video.setFocus(true)
    m.musicVideoStarting = false
end sub

sub startPlayback(item as Object, url as String, streamFormat as String)
    stopPreview()
    if item.mediaId = "" then
        m.status.text = "This item is missing its Orion media id."
        return
    end if
    content = CreateObject("roSGNode", "ContentNode")
    content.title = item.title
    content.url = url
    content.streamFormat = streamFormat
    m.status.text = "Starting " + item.title + "..."
    m.video.content = content
    m.video.visible = true
    m.video.control = "play"
    if m.musicActive then
        m.video.setFocus(false)
        m.top.setFocus(true)
    else
        m.video.setFocus(true)
    end if
end sub

sub onVideoState(event as Object)
    state = event.getData()
    if not m.video.visible then return
    if state <> m.video.state then return
    if m.musicActive then
        onMusicState(state)
        return
    end if
    if state = "error" then
        failure = "Playback error (" + m.video.errorCode.ToStr() + "): " + m.video.errorMsg
        print "[Orion Playback] "; failure
        closeVideo()
        showPlaybackError(failure)
    else if state = "finished" then
        if m.musicVideoStarting then return
        if startNextMusicVideo() then return
        closeVideo()
    end if
end sub

sub showPlaybackError(failure as String)
    m.status.text = failure
    m.status.visible = true
    dialog = CreateObject("roSGNode", "Dialog")
    dialog.title = "Playback failed"
    dialog.message = failure
    dialog.buttons = ["OK"]
    dialog.observeField("buttonSelected", "dismissPlaybackError")
    m.top.dialog = dialog
end sub

sub dismissPlaybackError()
    if m.top.dialog <> invalid then m.top.dialog.close = true
end sub

sub closeVideo()
    if m.loader <> invalid and m.loader.mode = "queuePage" then cancelLoader()
    m.musicActive = false
    m.musicStarting = false
    m.musicScreen.visible = false
    m.musicArt.uri = ""
    m.musicQueue = []
    m.musicIndex = -1
    m.musicQueueLoading = false
    m.video.enableUI = true
    m.video.visible = false
    m.video.control = "stop"
    m.video.content = invalid
    clearMusicVideoAutoplay()
    if not restoreGuideFocus() then focusLibraryShelf()
end sub

function restoreGuideFocus() as Boolean
    index = m.playbackGuideIndex
    m.playbackGuideIndex = -1
    if index < 0 or not m.guideGrid.visible or m.guideContent = invalid then return false
    if index >= m.guideContent.getChildCount() then return false
    m.guideGrid.jumpToItem = index
    m.guideGrid.setFocus(true)
    return true
end function

sub renderNavSelection()
    m.navSelection.translation = [244 + (m.navIndex * 120), 23]
    ' Solid pill while the menu has focus, faint pill for the current section.
    uri = "pkg:/images/pill-idle.png"
    if m.navActive then uri = "pkg:/images/pill-active.png"
    m.navSelection.uri = uri
    m.navSelection.visible = true
    for index = 0 to 7
        label = m.top.findNode("navLabel" + index.ToStr())
        if label <> invalid then
            label.color = "0xC9CDD5FF"
            if index = m.navIndex then
                label.color = "0xFFFFFFFF"
                if m.navActive then label.color = "0x0A0C12FF"
            end if
        end if
    end for
    icon = m.top.findNode("navSearchIcon")
    icon.blendColor = "0xFFFFFFFF"
    if m.navActive and m.navIndex = 6 then icon.blendColor = "0x0A0C12FF"
    m.navTooltip.visible = false
end sub
sub buildNavigationMenu()
    root = CreateObject("roSGNode", "ContentNode")
    for each entry in m.navEntries
        node = root.createChild("ContentNode")
        node.title = entry.label
        node.hdPosterUrl = entry.icon
    end for
    m.navGrid.content = root
end sub

sub showNavigationMenu()
    hideFocusPopup()
    m.manualShelfFocus = false
    m.manualFocusBorder.visible = false
    m.navActive = true
    m.navGrid.jumpToItem = m.navIndex
    renderNavSelection()
    m.top.setFocus(true)
end sub

sub returnToTopNavigation()
    m.rowScrollTimer.control = "stop"
    m.pageScrollAnimation.control = "stop"
    m.rowScrollBusy = false
    m.pendingShelfStart = -1
    m.pendingScrollDirection = ""
    m.shelfStart = 0
    renderShelfWindow()
    setPageScrollPosition(0)
    showNavigationMenu()
end sub

sub hideNavigationMenu(focusShelf as Boolean)
    m.navActive = false
    renderNavSelection()
    if focusShelf then focusLibraryShelf()
end sub

sub onNavFocused()
    focused = m.navGrid.itemFocused
    if focused = invalid or focused < 0 or focused >= m.navEntries.Count() then return
    m.navIndex = focused
    renderNavSelection()
end sub

sub onNavSelected()
    selected = m.navGrid.itemSelected
    if selected = invalid or selected < 0 or selected >= m.navEntries.Count() then return
    m.navIndex = selected
    openSelectedNavigation()
end sub

sub openSelectedNavigation()
    entry = m.navEntries[m.navIndex]
    hideNavigationMenu(false)
    section = entry.section
    if section = "settings" then
        openSettingsDialog()
    else if section = "search" then
        openSearchDialog()
    else if section = "home" then
        m.backStack = []
        loadHome()
    else if section = "moviesHub" then
        pushCurrentLocation()
        loadMediaHub("movies")
    else if section = "tvShowsHub" then
        pushCurrentLocation()
        loadMediaHub("tvShows")
    else if section = "musicHub" then
        pushCurrentLocation()
        loadMediaHub("music")
    else if section = "musicVideosHub" then
        pushCurrentLocation()
        loadMediaHub("musicVideos")
    else if section = "iptv" then
        pushCurrentLocation()
        loadGuide()
    else
        pushCurrentLocation()
        loadBrowse(section, 0)
    end if
end sub

sub openSearchDialog()
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.keyboardDomain = "generic"
    dialog.title = "Search Orion: hold the mic button and say a show"
    dialog.text = ""
    dialog.buttons = ["Search", "Cancel"]
    dialog.observeField("buttonSelected", "onSearchDialog")
    m.searchDialog = dialog
    m.top.dialog = dialog
    ' lets the voice remote dictate into the search box
    if dialog.textEditBox <> invalid then dialog.textEditBox.voiceEnabled = true
end sub

sub onSearchDialog(event as Object)
    if event = invalid then return
    query = m.top.dialog.text.Trim()
    m.top.dialog = invalid
    if event.getData() = 0 and query <> "" then
        pushCurrentLocation()
        loadSearch(query)
    else
        focusLibraryShelf()
    end if
end sub

' Keep actual navigation history.  A Roku Back press must return to the
' screen the viewer came from, not merely remove focus from the side menu.
sub pushCurrentLocation()
    if m.currentView = "profiles" then return
    m.backStack.Push(currentLocation())
end sub

function currentLocation() as Object
    if m.gridActive then return { view: "grid", section: m.gridSection, title: m.gridTitle, position: gridPosition(), hubType: m.gridHubType }
    if m.currentView = "home" then return { view: "home" }
    if m.currentView = "guide" then return { view: "guide" }
    if m.currentView = "episodes" then
        return { view: "episodes", showName: m.currentShowName }
    end if
    if m.isHub then return { view: "hub", mediaType: m.currentSection }
    return { view: "browse", section: m.currentSection, page: m.currentPage }
end function

sub goBack()
    cancelLoader()
    closeGrid()
    stopPreview()
    m.status.visible = false
    if m.backStack.Count() = 0 then
        if m.homeContent <> invalid then
            m.previewFailed = false
            setGuideVisible(false)
            setShelfContent(m.homeContent)
            m.currentView = "home"
            m.currentSection = ""
            m.currentPage = 0
            m.isHub = false
            m.status.text = "Browse your libraries • Press * for server settings"
            focusLibraryShelf()
            requestHomePreview()
        else
            loadHome()
        end if
        return
    end if

    index = m.backStack.Count() - 1
    destination = m.backStack[index]
    m.backStack.Delete(index)
    view = stringValue(destination, "view")
    if view = "home" then
        if m.homeContent <> invalid then
            m.previewFailed = false
            setGuideVisible(false)
            setShelfContent(m.homeContent)
            m.currentView = "home"
            m.currentSection = ""
            m.currentPage = 0
            m.isHub = false
            m.status.text = "Browse your libraries • Press * for server settings"
            focusLibraryShelf()
            requestHomePreview()
        else
            loadHome()
        end if
    else if view = "hub" then
        loadMediaHub(stringValue(destination, "mediaType"))
    else if view = "grid" then
        openGrid(stringValue(destination, "section"), stringValue(destination, "title"), intValue(destination, "position"), stringValue(destination, "hubType"))
    else if view = "guide" then
        loadGuide()
    else if view = "episodes" then
        loadEpisodes(stringValue(destination, "showName"))
    else
        loadBrowse(stringValue(destination, "section"), intValue(destination, "page"))
    end if
end sub

sub openPinDialog(userName as String)
    requestSignInEmail(userName)
end sub

sub showPinDialog(userName as String)
    beginLaunchDialog()
    m.pendingUserName = userName
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.keyboardDomain = "password"
    dialog.title = "Enter PIN or password for " + userName
    if m.signInEmail <> invalid and m.signInEmail <> "" then dialog.title = userName + " (" + m.signInEmail + "): PIN or password"
    dialog.text = ""
    dialog.buttons = ["Sign In", "Cancel"]
    dialog.observeField("buttonSelected", "onPinDialog")
    m.pinDialog = dialog
    m.top.dialog = dialog
end sub

sub onPinDialog(event as Object)
    if event = invalid then return
    if m.pinDialog = invalid then return
    if not m.pinDialog.isSameNode(event.getRoSGNode()) then return
    credential = m.pinDialog.text
    m.pinDialog.unobserveField("buttonSelected")
    m.pinDialog = invalid
    m.top.dialog = invalid
    if event.getData() = 0 then
        startLogin(m.pendingUserName, credential)
    else
        focusLibraryShelf()
    end if
end sub

sub openServerDialog()
    if m.serverDialog <> invalid then return
    beginLaunchDialog()
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.keyboardDomain = "alphanumeric"
    dialog.title = "Orion server address"
    dialog.text = normalizeServer(m.top.serverUrl)
    dialog.buttons = ["Test and save", "Cancel"]
    dialog.observeField("buttonSelected", "onServerDialog")
    m.serverDialog = dialog
    m.top.dialog = dialog
end sub

sub onServerDialog(event as Object)
    if event = invalid then return
    if m.serverDialog = invalid then return
    if not m.serverDialog.isSameNode(event.getRoSGNode()) then return
    server = normalizeServer(m.serverDialog.text)
    m.serverDialog.unobserveField("buttonSelected")
    m.serverDialog = invalid
    m.top.dialog = invalid
    if event.getData() = 0 then
        beginConnectionCheck(server, true)
    else
        openSettingsDialog()
    end if
end sub

sub clearProfile()
    m.token = ""
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Delete("userToken")
    registry.Delete("accountEmail")
    registry.Delete("accountEmailProfile")
    registry.Flush()
end sub

sub applyTheme(item as Object)
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Write("themeBackground", rokuColor(item.backgroundColor, "080D1A"))
    registry.Write("themeCard", rokuColor(item.cardColor, "171D33"))
    registry.Write("themeAccent", rokuColor(item.accentColor, "2563EB"))
    registry.Write("themeText", rokuColor(item.textColor, "F9FAFB"))
    registry.Write("themeMuted", rokuColor(item.mutedColor, "9CA3AF"))
    registry.Flush()
    applySavedTheme()
    m.status.text = item.title + " is now your Roku theme."
    loadHome()
end sub

sub applySavedTheme()
    m.background.color = "0x111315FF"
    m.sidebar.color = "0x00000000"
    m.hero.color = "0x111315FF"
    m.scrollUniformBackground.color = "0x111315FF"
    m.title.color = "0xFFFFFFFF"
    m.status.color = "0x96A2B3FF"
    m.serverLabel.color = "0x7F8A98FF"
    m.connectionLabel.color = "0xB7C0CCFF"
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if m.startupActive = true then
        if key = "back" then finishStartupAnimation()
        return true
    end if
    if doorbellKey(key) then return true
    if m.settingsPage.visible then
        if key = "back" then
            closeSettingsPage()
            return true
        end if
        return false
    end if
    if m.musicActive then return musicKey(key)
    m.cardTrailerDelay.control = "stop"
    if m.cardTrailerItem <> invalid then
        stopPreview()
        if m.currentView = "home" then requestHomePreview()
        if key = "back" then
            scheduleLibraryPreview()
            return true
        end if
    end if
    if m.gridActive and not m.video.visible then
        handled = gridKey(key)
        return handled
    end if
    if canRotatePreviews() and (key = "left" or key = "right" or key = "up" or key = "down") then
        heroData = m.previewHeroData
        stopPreview()
        if m.heroPlayButton.hasFocus() or m.heroDetailsButton.hasFocus() then m.previewHeroData = heroData
        scheduleLibraryPreview()
    end if
    print "[Orion Navigation] key="; key; " nav="; m.navActive; " shelf="; m.manualShelfFocus; " row="; m.shelfStart
    if key = "back" and m.video.visible then
        closeVideo()
        return true
    end if
    if key = "back" and m.playbackGuideIndex >= 0 and m.loader <> invalid then
        if m.loader.mode = "channelPlay" then
            cancelLoader()
            restoreGuideFocus()
            return true
        end if
    end if
    if not m.video.visible and (m.heroPlayButton.hasFocus() or m.heroDetailsButton.hasFocus()) then
        if key = "left" then
            m.heroPlayButton.setFocus(true)
            return true
        else if key = "right" then
            m.heroDetailsButton.setFocus(true)
            return true
        else if key = "down" then
            hideFocusPopup()
            focusLibraryShelf()
            return true
        else if key = "up" then
            returnToTopNavigation()
            return true
        end if
    end if

    if not m.video.visible and m.navActive then
        if m.loader <> invalid and key = "back" then
            goBack()
            return true
        end if
        if key = "left" then
            if m.navIndex > 0 then m.navIndex = m.navIndex - 1
            m.navGrid.jumpToItem = m.navIndex
            renderNavSelection()
            return true
        else if key = "right" then
            if m.navIndex < m.navEntries.Count() - 1 then m.navIndex = m.navIndex + 1
            m.navGrid.jumpToItem = m.navIndex
            renderNavSelection()
            return true
        else if LCase(key) = "ok" then
            openSelectedNavigation()
            return true
        else if key = "down" or key = "back" then
            if m.loader <> invalid then return true
            hideNavigationMenu(true)
            if key = "down" then scheduleCardTrailer()
            return true
        else if key = "options" then
            openSettingsDialog()
            return true
        end if
        return true
    end if

    if not m.video.visible and m.manualShelfFocus then
        if m.rowScrollBusy then return true
        if m.loader <> invalid and m.loader.mode <> "hubPage" then
            if key = "back" then
                goBack()
            else if key = "options" then
                openSettingsDialog()
            else
                showNavigationMenu()
            end if
            return true
        end if
        row = m.shelfContent.getChild(m.shelfStart)
        if row = invalid then return true

        if key = "right" then
            if m.manualItemIndex < row.getChildCount() - 1 then
                m.manualItemIndex = m.manualItemIndex + 1
                updateManualShelfItem()
                scheduleCardTrailer()
            end if
            return true
        else if key = "left" then
            if m.manualItemIndex > 0 then
                m.manualItemIndex = m.manualItemIndex - 1
                updateManualShelfItem()
                scheduleCardTrailer()
            else
                if m.pageScrolled then
                    m.shelfStart = 0
                    renderShelfWindow()
                    setPageScrollPosition(0)
                end if
                showNavigationMenu()
            end if
            return true
        else if key = "down" then
            scrollToNextShelf()
            return true
        else if key = "up" then
            returnToTopNavigation()
            return true
        else if LCase(key) = "ok" then
            activateItem(row.getChild(m.manualItemIndex))
            return true
        else if key = "back" then
            if m.currentView <> "home" and m.currentView <> "profiles" then goBack()
            return true
        else if key = "options" then
            openSettingsDialog()
            return true
        end if
        return true
    end if

    if key = "back" and not m.video.visible and m.currentView <> "home" and m.currentView <> "profiles" then
        goBack()
        return true
    end if
    if key = "options" and not m.video.visible then
        openSettingsDialog()
        return true
    end if
    return false
end function

function itemTitle(item as Object, kind as String) as String
    title = stringValue(item, "title")
    if title = "" then title = "Untitled"
    return title
end function

function itemSubtitle(item as Object, kind as String) as String
    subtitle = stringValue(item, "subtitle")
    if subtitle <> "" then return subtitle
    if kind = "theme" then return "Apply this server theme"
    if kind = "channel" then return "Orion live channel"
    if kind = "iptv" then return "Live TV"
    return stringValue(item, "year")
end function

function itemDescription(item as Object) as String
    description = stringValue(item, "description")
    if description <> "" then return description
    description = stringValue(item, "overview")
    if description <> "" then return description
    description = stringValue(item, "summary")
    if description <> "" then return description
    return stringValue(item, "plot")
end function

function profileSubtitle(user as Object) as String
    label = stringValue(user, "role")
    maxRating = stringValue(user, "maxRating")
    if maxRating <> "" then label = label + " • Up to " + maxRating
    if label = "" then label = "Orion profile"
    return label
end function

function imageUrl(value as String) as String
    if value = "" then return ""
    if Instr(1, value, "https://image.tmdb.org/") = 1 then
        return appendToken(normalizeServer(m.top.serverUrl) + "/api/poster?u=" + value.EncodeUriComponent())
    end if
    if Left(value, 4) = "http" then return value
    if Left(value, 1) = "/" then
        result = normalizeServer(m.top.serverUrl) + value
        if Instr(1, value, "/api/roku/artwork/") > 0 then return appendToken(result)
        return result
    end if
    return ""
end function

function stringValue(item as Object, key as String) as String
    if item = invalid then return ""
    value = item[key]
    if value = invalid then return ""
    return value.ToStr()
end function

function intValue(item as Object, key as String) as Integer
    if item = invalid then return 0
    value = item[key]
    if value = invalid then return 0
    return Int(Val(value.ToStr()))
end function

function themeColor(item as Object, key as String, fallback as String) as String
    vars = item.vars
    if vars = invalid then return fallback
    value = vars[key]
    if value = invalid then return fallback
    if value = "" then return fallback
    return rokuColor(value, fallback)
end function

function appendToken(url as String) as String
    if m.token = "" then return url
    separator = "?"
    if Instr(1, url, "?") > 0 then separator = "&"
    return url + separator + "token=" + m.token
end function

function sectionLabel(section as String) as String
    if section = "tvShows" then return "TV Shows"
    if section = "musicVideos" then return "Music Videos"
    if section = "iptv" then return "Live TV"
    if section = "channels" then return "Orion Channels"
    if section = "themes" then return "Themes"
    if section = "moviesHub" then return "Movies"
    if section = "tvShowsHub" then return "TV Shows"
    if section = "collections" then return "Collections"
    if Left(section, 12) = "collections:" then return "Collections"
    if Left(section, 9) = "networks:" then return "Networks"
    if Left(section, 8) = "network:" then return "Network"
    if Left(section, 7) = "genres:" then return "Categories"
    if Left(section, 6) = "genre:" then return "Category"
    if Left(section, 11) = "collection:" then return "Collection"
    if Left(section, 7) = "custom:" then return "Library"
    return section
end function

function countText(value as Dynamic) as String
    if value = invalid then return "0"
    return value.ToStr()
end function

function normalizeServer(value as String) as String
    server = value.Trim()
    if server = "" then return ""
    scheme = LCase(Left(server, 8))
    if Left(scheme, 7) <> "http://" and scheme <> "https://" then
        if Instr(1, server, "://") > 0 then return ""
        server = "http://" + server
    end if
    while Len(server) > 0 and Right(server, 1) = "/"
        server = Left(server, Len(server) - 1)
    end while
    return server
end function

function rokuColor(value as Dynamic, fallback as String) as String
    color = ""
    if value <> invalid then color = value.ToStr()
    if Left(color, 1) = "#" then color = Mid(color, 2)
    if Len(color) <> 6 then color = fallback
    if Left(color, 1) = "#" then color = Mid(color, 2)
    return UCase(color)
end function

sub beginLaunchDialog()
    if m.launchComplete then return
    if m.launchDialog then return
    m.launchDialog = true
    m.top.signalBeacon("AppDialogInitiate")
end sub

sub onLaunchRequest()
    request = m.top.launchRequest
    if type(request) <> "roAssociativeArray" then return
    normalized = {}
    for each key in request
        normalized[LCase(key)] = request[key]
    end for
    id = normalized.contentid
    media = normalized.mediatype
    if type(id) <> "roString" and type(id) <> "String" then return
    if type(media) <> "roString" and type(media) <> "String" then return
    if id = "" or Len(id) > 255 then return
    kind = ""
    media = LCase(media)
    if media = "movie" or media = "episode" or media = "shortformvideo" or media = "tvspecial" then kind = "video"
    if media = "live" then kind = "live"
    ' Orion has no series id: for series and season the contentId is the show title.
    if media = "series" or media = "season" then kind = media
    if kind = "" then
        if m.launchComplete then loadHome()
        return
    end if
    m.pendingDeepLink = { id: id, kind: kind }
    if m.launchComplete and m.token <> "" then resolveDeepLink()
end sub

sub resolveDeepLink()
    if m.pendingDeepLink = invalid then return
    request = m.pendingDeepLink
    m.pendingDeepLink = invalid
    if m.video.visible then closeVideo()
    clearMusicVideoAutoplay()
    m.resolvingDeepLink = true
    m.deepLinkShow = invalid
    ' The server verifies the id and the authenticated user's access.
    if request.kind = "live" then
        m.playbackGuideIndex = -1
        startChannelPlayback({ mediaId: request.id, title: "Live TV" })
    else if request.kind = "series" or request.kind = "season" then
        m.backStack = []
        loadEpisodes(request.id)
        m.deepLinkShow = { name: request.id, play: request.kind = "series" }
    else
        startVideoPlayback({ mediaId: request.id, title: "Orion" })
    end if
end sub

' A series link plays the show's first episode. A season link stays on the
' episode list. An unknown show goes to Home.
sub finishDeepLinkShow(data as Object)
    if m.deepLinkShow = invalid then return
    request = m.deepLinkShow
    m.deepLinkShow = invalid
    if stringValue(data, "title") <> request.name then return
    if data.items = invalid or data.items.Count() = 0 then
        m.resolvingDeepLink = false
        loadHome()
    else if request.play then
        first = data.items[0]
        startVideoPlayback({ mediaId: stringValue(first, "id"), title: stringValue(first, "title") })
    else
        m.resolvingDeepLink = false
    end if
end sub

sub onMemoryPressure()
    m.lowMemory = m.top.memoryPressure
    if not m.lowMemory then return
    stopPreview()
    if m.previewLoader <> invalid then
        m.previewLoader.unobserveField("payload")
        m.previewLoader.unobserveField("error")
        m.previewLoader = invalid
    end if
    m.previewVideo.content = invalid
    m.scrollPreviewContent = invalid
    print "[Orion Memory] Background previews released; foreground playback retained."
end sub

function posterUri(value as Dynamic) as String
    if type(value) = "String" or type(value) = "roString" then return value
    return ""
end function
