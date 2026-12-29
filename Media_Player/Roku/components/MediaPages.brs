' The TV Shows and Movies pages, the page of a show, the tabs above them and the
' small menu at the left edge. LibraryPage draws; this decides.
'
' A page is kept as { kind, section, showName, season, content, row, columns, tab, version }
' and goes whole onto the way back, so Back shows it at once and in the same place.

sub initMediaPages()
    m.libraryPage = m.top.findNode("libraryPage")
    m.libraryPage.observeField("trailerEnd", "onPageTrailerEnd")
    m.tabBar = m.top.findNode("tabBar")
    m.tabBar.labels = ["Recommended", "Browse", "Collections", "Networks", "Categories"]
    m.sideMenu = m.top.findNode("sideMenu")
    entries = []
    for each entry in m.navEntries
        icon = entry.icon
        if icon = "" then icon = "pkg:/images/icon-gear.png"
        entries.Push({ label: entry.label, icon: icon })
    end for
    m.sideMenu.entries = entries
    m.page = invalid
    m.pageActive = false
    m.pageRefresh = invalid
    m.watchVersion = 0
    m.gridTab = -1
end sub

' ── Opening and leaving ─────────────────────────────────────────────────────
sub loadLibraryPage(section as String)
    stopPreview()
    m.currentView = "library"
    m.currentSection = section
    m.isHub = false
    m.status.text = "Loading " + sectionLabel(section) + "..."
    startLoader("library", section, 0, "", "", "")
end sub

sub renderLibraryPage(data as Object)
    showPage({ kind: "library", section: data.section, showName: "", season: "", content: pageContentOf(data), row: 0, columns: {}, tab: -1, version: m.watchVersion })
end sub

sub renderEpisodes(data as Object)
    showPage({ kind: "episodes", listed: data.listed = true, section: m.currentShowSection, showName: stringValue(data, "title"), season: m.currentSeason, content: pageContentOf(data), row: 0, columns: {}, tab: -1, version: m.watchVersion })
    finishDeepLinkShow(data)
end sub

function pageContentOf(data as Object) as Object
    root = CreateObject("roSGNode", "ContentNode")
    rows = data.rows
    section = "tvShows"
    if data.mode = "library" then
        section = data.section
    else
        rows = [{ title: stringValue(data, "heading"), items: data.items }]
    end if
    for each entry in rows
        if entry.items <> invalid and entry.items.Count() > 0 then
            row = createRow(root, stringValue(entry, "title"))
            for each item in entry.items
                addItem(row, item, stringValue(item, "kind"), section)
            end for
        end if
    end for
    return root
end function

sub showPage(page as Object)
    setGuideVisible(false)
    closeGrid()
    stopPreview()
    hideFocusPopup()
    m.cardTrailerDelay.control = "stop"
    m.status.visible = false
    m.page = page
    m.pageActive = true
    m.currentView = page.kind
    m.currentSection = page.section
    m.isHub = false
    m.navActive = false
    m.manualShelfFocus = false
    m.pageContent.visible = false
    m.pageScrollTrack.visible = false
    m.pageScrollThumb.visible = false
    m.libraryPage.content = page.content
    m.libraryPage.visible = true
    if page.content.getChildCount() = 0 then page.tab = 0
    placeTabs()
    updateSideMenu()
    focusPage()
end sub

sub closePage()
    if not m.pageActive then return
    stopCardTrailer()
    m.pageActive = false
    m.page = invalid
    dropTask(m.pageRefresh)
    m.pageRefresh = invalid
    m.libraryPage.visible = false
    m.libraryPage.content = invalid
    m.pageContent.visible = true
    placeTabs()
    updateSideMenu()
end sub

sub focusPage()
    m.navActive = false
    m.manualShelfFocus = false
    m.top.setFocus(true)
    renderPage()
    refreshPage()
end sub

function pageColumn(page as Object) as Integer
    column = page.columns[page.row.ToStr()]
    if column = invalid then return 0
    return column
end function

sub renderPage()
    page = m.page
    if page.content.getChildCount() > 0 then m.libraryPage.place = { row: page.row, item: pageColumn(page), focused: page.tab < 0 }
    m.tabBar.state = { open: 0, focus: page.tab }
    followPageTrailer()
end sub

' ── The trailer of the title in focus ───────────────────────────────────────
' The title it would play for, or invalid while something else has the screen.
function pageTrailerItem() as Dynamic
    if not m.pageActive or m.page.tab >= 0 or m.sideMenu.index >= 0 or m.moviePage.visible then return invalid
    if m.lowMemory or m.video.visible or m.loader <> invalid or m.liveGuide.visible then return invalid
    if m.settingsPage.visible or m.searchPage.visible or m.top.dialog <> invalid then return invalid
    row = m.page.content.getChild(m.page.row)
    if row = invalid then return invalid
    return row.getChild(pageColumn(m.page))
end function

' A show has one trailer, for its seasons and episodes too.
function trailerShowOf(item as Object) as String
    if m.pageActive and m.page.section = "tvShows" then return firstOf([item.showName, m.page.showName, item.title])
    if item.orionKind = "show" then return firstOf([item.showName, item.title])
    if item.section = "tvShows" then return item.showName
    return ""
end function

function trailerKeyOf(item as Object) as String
    return firstOf([trailerShowOf(item), item.mediaId])
end function

' Starts after a moment on a title, and goes on while the focus stays with the same show.
sub followPageTrailer()
    item = pageTrailerItem()
    if item <> invalid then
        key = trailerKeyOf(item)
        if m.cardTrailerItem <> invalid then
            if trailerKeyOf(m.cardTrailerItem) = key then return
        end if
        if key = m.lastCompletedPreview then return
        m.lastCompletedPreview = ""
    end if
    stopPreview()
    m.cardTrailerDelay.control = "start"
end sub

sub onPageTrailerEnd()
    if m.cardTrailerItem = invalid then return
    m.lastCompletedPreview = trailerKeyOf(m.cardTrailerItem)
    stopCardTrailer()
end sub

function pageKey(key as String) as Boolean
    if not m.pageActive or m.video.visible or m.liveGuide.visible then return false
    ' Something else is on its way.
    if m.loader <> invalid then
        if key = "back" then goBack()
        return true
    end if
    page = m.page
    if key = "back" then
        goBack()
        return true
    else if key = "options" and page.kind = "episodes" then
        openPanel("show")
        return true
    else if key = "options" then
        openSettingsDialog()
        return true
    end if
    if page.tab >= 0 then
        tabKey(key, page.section)
        return true
    end if
    row = page.content.getChild(page.row)
    column = pageColumn(page)
    if LCase(key) = "ok" or key = "play" then
        activateItem(row.getChild(column))
        return true
    end if
    if key = "left" and column = 0 then
        openSideMenu()
        return true
    end if
    if key = "left" then page.columns[page.row.ToStr()] = column - 1
    if key = "right" and column < row.getChildCount() - 1 then page.columns[page.row.ToStr()] = column + 1
    if key = "down" and page.row < page.content.getChildCount() - 1 then page.row = page.row + 1
    if key = "up" then
        if page.row > 0 then
            page.row = page.row - 1
        else if page.kind = "library" then
            page.tab = 0
        end if
    end if
    renderPage()
    return true
end function

' ── Keeping Continue Watching and the progress bars right ───────────────────
sub refreshPage()
    if not m.pageActive or m.page.version = m.watchVersion then return
    dropTask(m.pageRefresh)
    m.page.version = m.watchVersion
    m.pageRefresh = newTask(m.page.kind, "")
    m.pageRefresh.section = m.page.section
    m.pageRefresh.showName = m.page.showName
    m.pageRefresh.season = m.page.season
    m.pageRefresh.observeField("payload", "onPageRefreshed")
    m.pageRefresh.control = "RUN"
end sub

' The viewer stays on the title they were on, wherever it is now.
sub onPageRefreshed(event as Object)
    if not m.pageActive or m.pageRefresh = invalid then return
    if not m.pageRefresh.isSameNode(event.getRoSGNode()) then return
    data = ParseJson(event.getData())
    if data = invalid then return
    if data.mode <> m.page.kind then return
    content = pageContentOf(data)
    if content.getChildCount() = 0 then return
    page = m.page
    before = page.content.getChild(page.row)
    page.content = content
    page.listed = data.listed = true
    m.libraryPage.content = content
    if before <> invalid then
        name = before.title
        item = before.getChild(pageColumn(page))
        page.columns = {}
        page.row = 0
        for index = 0 to content.getChildCount() - 1
            row = content.getChild(index)
            if row.title = name then
                page.row = index
                for column = 0 to row.getChildCount() - 1
                    if item <> invalid and row.getChild(column).mediaId = item.mediaId then page.columns[index.ToStr()] = column
                end for
            end if
        end for
    end if
    renderPage()
end sub

' ── Tabs ────────────────────────────────────────────────────────────────────
function tabSections(library as String) as Object
    return ["", library, "collections:" + library, "networks:" + library, "genres:" + library]
end function

' Which tab a grid belongs to: { library, open }, or invalid for every other grid.
function tabOfGrid() as Dynamic
    if not m.gridActive then return invalid
    for each library in ["movies", "tvShows"]
        sections = tabSections(library)
        for index = 1 to sections.Count() - 1
            if sections[index] = m.gridSection then return { library: library, open: index }
        end for
    end for
    return invalid
end function

' The bar belongs to the library's page and to the grids behind its tabs.
sub placeTabs()
    m.gridTab = -1
    tabs = tabOfGrid()
    m.tabBar.visible = tabs <> invalid or (m.pageActive and m.currentView = "library")
    if tabs <> invalid then
        m.tabBar.translation = [56, 16]
        m.tabBar.state = { open: tabs.open, focus: -1 }
    else
        m.tabBar.translation = [72, 32]
    end if
    m.gridTitleLabel.visible = tabs = invalid
    m.gridFocusLabel.translation = [56, 42]
    m.gridFocusLabel.width = 900
    if tabs <> invalid then
        m.gridFocusLabel.translation = [790, 26]
        m.gridFocusLabel.width = 306
    end if
end sub

' On the library's own page.
sub tabKey(key as String, library as String)
    if key = "left" then
        if m.page.tab = 0 then
            openSideMenu()
            return
        end if
        m.page.tab = m.page.tab - 1
    else if key = "right" and m.page.tab < 4 then
        m.page.tab = m.page.tab + 1
    else if (key = "down" or (LCase(key) = "ok" and m.page.tab = 0)) and m.page.content.getChildCount() > 0 then
        m.page.tab = -1
    else if LCase(key) = "ok" and m.page.tab > 0 then
        section = tabSections(library)[m.page.tab]
        m.page.tab = -1
        pushCurrentLocation()
        loadBrowse(section, 0)
        return
    end if
    renderPage()
end sub

' On a grid behind a tab. Returns false when the grid should have the key.
function gridTabKey(key as String) as Boolean
    if m.gridTab < 0 then return false
    tabs = tabOfGrid()
    if key = "back" or key = "down" then
        m.gridTab = -1
    else if key = "left" and m.gridTab = 0 then
        openSideMenu()
        return true
    else if key = "left" then
        m.gridTab = m.gridTab - 1
    else if key = "right" and m.gridTab < 4 then
        m.gridTab = m.gridTab + 1
    else if LCase(key) = "ok" then
        chosen = m.gridTab
        m.gridTab = -1
        if chosen = 0 then
            openRecommended(tabs.library)
            return true
        else if chosen <> tabs.open then
            loadBrowse(tabSections(tabs.library)[chosen], 0)
            return true
        end if
    end if
    m.tabBar.state = { open: tabs.open, focus: m.gridTab }
    renderGrid()
    return true
end function

sub focusGridTabs()
    tabs = tabOfGrid()
    m.gridTab = tabs.open
    m.tabBar.state = { open: tabs.open, focus: m.gridTab }
    renderGrid()
end sub

' Usually the page the grid was opened from, exactly as it was.
sub openRecommended(library as String)
    if m.backStack.Count() > 0 then
        last = m.backStack.Peek()
        if last.view = "page" and last.page.kind = "library" and last.page.section = library then
            goBack()
            return
        end if
    end if
    loadMediaHub(library)
end sub

' ── The menu at the left edge ───────────────────────────────────────────────
sub updateSideMenu()
    if m.sideMenu = invalid then return
    if m.currentUser <> invalid then m.sideMenu.viewer = stringValue(m.currentUser, "name")
    m.sideMenu.current = menuEntryShown()
    m.sideMenu.visible = m.pageActive or m.moviePage.visible or m.sideMenu.index >= 0
end sub

sub openSideMenu()
    m.sideMenu.index = menuEntryShown()
    updateSideMenu()
    stopPreview()
end sub

' The entry of the menu the screen belongs to.
function menuEntryShown() as Integer
    section = m.currentSection
    tabs = tabOfGrid()
    if tabs <> invalid then section = tabs.library
    index = { "movies": 2, "tvShows": 1 }[section]
    if index = invalid then return 0
    return index
end function

sub closeSideMenu()
    m.sideMenu.index = -1
    updateSideMenu()
    if m.pageActive then followPageTrailer()
end sub

function sideMenuKey(key as String) as Boolean
    if m.sideMenu.index < 0 then return false
    if key = "back" or key = "right" or key = "left" then
        closeSideMenu()
    else if key = "up" and m.sideMenu.index > 0 then
        m.sideMenu.index = m.sideMenu.index - 1
    else if key = "down" and m.sideMenu.index < m.navEntries.Count() - 1 then
        m.sideMenu.index = m.sideMenu.index + 1
    else if LCase(key) = "ok" then
        m.navIndex = m.sideMenu.index
        closeSideMenu()
        if m.moviePage.visible and m.navEntries[m.navIndex].section <> "settings" then hideMoviePage()
        openSelectedNavigation()
    end if
    return true
end function
