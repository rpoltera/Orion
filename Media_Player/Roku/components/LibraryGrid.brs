' Full-page library grid with a # A-Z bar, like the web library pages.
' Ten posters across and four rows down. The server sends 100 titles a page
' (ten full rows), so pages join without gaps in either direction.

sub initLibraryGrid()
    m.gridActive = false
    m.gridGroup = m.top.findNode("libraryGrid")
    m.gridTitleLabel = m.top.findNode("gridTitle")
    m.gridFocusLabel = m.top.findNode("gridFocusName")
    m.gridCountLabel = m.top.findNode("gridCount")
    m.gridMessage = m.top.findNode("gridMessage")
    m.gridRailGroup = m.top.findNode("gridRail")
    m.gridRailMark = m.top.findNode("gridRailMark")
    tileHolder = m.top.findNode("gridTiles")
    m.gridTiles = []
    for slot = 0 to 39
        tile = tileHolder.createChild("GridTile")
        tile.translation = [(slot mod 10) * 114, Int(slot / 10) * 162]
        tile.visible = false
        m.gridTiles.Push(tile)
    end for
    m.gridChars = ["#"]
    for code = 65 to 90
        m.gridChars.Push(Chr(code))
    end for
    m.gridRailLabels = []
    for index = 0 to m.gridChars.Count() - 1
        label = m.gridRailGroup.createChild("Label")
        label.translation = [0, index * 23]
        label.width = 40
        label.height = 22
        label.horizAlign = "center"
        label.vertAlign = "center"
        label.font = "font:SmallestBoldSystemFont"
        label.text = m.gridChars[index]
        m.gridRailLabels.Push(label)
    end for
    m.gridLoader = invalid
    m.gridItems = invalid
    m.gridHubContent = invalid
    m.gridNextTitle = ""
    resetGridState()
end sub

sub resetGridState()
    m.gridSection = ""
    m.gridTitle = ""
    m.gridHubType = ""
    m.gridTotal = 0
    m.gridFirstPage = 0
    m.gridLastPage = 0
    m.gridIndex = 0
    m.gridTopRow = 0
    m.gridLetters = {}
    m.gridRailActive = false
    m.gridRailIndex = 0
    m.gridWaitingMove = 0
end sub

function isGridSection(section as String) as Boolean
    return section <> "" and section <> "iptv" and section <> "channels" and section <> "themes" and section <> "search"
end function

' hubType is set when the grid was reached by scrolling down a library page.
sub openGrid(section as String, title as String, position as Integer, hubType as String)
    stopPreview()
    cancelLoader()
    closePage()
    hideFocusPopup()
    m.cardTrailerDelay.control = "stop"
    cancelGridLoader()
    resetGridState()
    m.gridSection = section
    m.gridTitle = title
    if m.gridTitle = "" then m.gridTitle = sectionLabel(section)
    m.gridHubType = hubType
    m.gridItems = invalid
    m.gridActive = true
    m.currentView = "grid"
    m.currentSection = section
    m.currentPage = 0
    m.isHub = false
    m.navActive = false
    m.manualShelfFocus = false
    m.rowScrollTimer.control = "stop"
    m.rowScrollBusy = false
    m.pageContent.visible = false
    m.pageScrollTrack.visible = false
    m.pageScrollThumb.visible = false
    m.gridGroup.visible = true
    m.gridTitleLabel.text = m.gridTitle
    placeTabs()
    renderGrid()
    m.gridMessage.text = "Loading..."
    m.gridMessage.visible = true
    m.top.setFocus(true)
    requestGridPage(Int(position / 100), "replace", position)
end sub

sub closeGrid()
    if m.gridActive <> true then return
    m.gridActive = false
    cancelGridLoader()
    m.cardTrailerDelay.control = "stop"
    stopCardTrailer()
    m.gridGroup.visible = false
    m.pageContent.visible = true
    placeTabs()
    ' Release poster textures while the grid is not showing.
    for each tile in m.gridTiles
        tile.itemContent = invalid
        tile.visible = false
    end for
    m.gridItems = invalid
end sub

sub exitGrid()
    hubType = m.gridHubType
    snapshot = m.gridHubContent
    closeGrid()
    if hubType <> "" and snapshot <> invalid and m.shelfContent <> invalid then
        if m.shelfContent.isSameNode(snapshot) then
            ' Return to the library page exactly as it was.
            if m.backStack.Count() > 0 then m.backStack.Pop()
            m.currentView = "browse"
            m.currentSection = hubType
            m.currentPage = 0
            m.isHub = true
            updateScrollBar()
            focusLibraryShelf()
            return
        end if
    end if
    goBack()
end sub

' Up from the first row: to the tabs, or out of a grid without them.
sub leaveGridTop()
    if tabOfGrid() <> invalid then focusGridTabs() else exitGrid()
end sub

function gridPosition() as Integer
    return m.gridFirstPage * 100 + m.gridIndex
end function

function gridCurrentItem() as Dynamic
    if m.gridItems = invalid then return invalid
    return m.gridItems.getChild(m.gridIndex)
end function

sub focusGrid()
    m.navActive = false
    m.manualShelfFocus = false
    m.top.setFocus(true)
    renderGrid()
end sub

sub cancelGridLoader()
    if m.gridLoader = invalid then return
    m.gridLoader.unobserveField("payload")
    m.gridLoader.unobserveField("error")
    m.gridLoader.control = "STOP"
    m.gridLoader = invalid
end sub

' how: "replace", "append" or "prepend"
sub requestGridPage(page as Integer, how as String, position as Integer)
    if m.gridLoader <> invalid then return
    m.gridRequestHow = how
    m.gridRequestPosition = position
    m.gridLoader = CreateObject("roSGNode", "OrionLoadTask")
    m.gridLoader.serverUrl = normalizeServer(m.top.serverUrl)
    m.gridLoader.mode = "gridPage"
    m.gridLoader.section = m.gridSection
    m.gridLoader.page = page
    m.gridLoader.token = m.token
    m.gridLoader.observeField("payload", "onGridLoaded")
    m.gridLoader.observeField("error", "onGridError")
    m.gridLoader.control = "RUN"
    if m.gridItems = invalid then beginWait("gridPage", m.gridTitle, { mode: "gridPage", page: page, how: how, position: position })
end sub

sub onGridError(event as Object)
    if m.gridLoader = invalid then return
    if not m.gridLoader.isSameNode(event.getRoSGNode()) then return
    failure = m.gridLoader.error
    if failure = "" then return
    print "[Orion Grid] error section="; m.gridSection; " message="; failure
    trying = m.gridItems = invalid and retryWait(m.gridLoader)
    cancelGridLoader()
    if trying then return
    endWait()
    m.gridWaitingMove = 0
    ' With posters on screen, the next move simply tries the page again.
    if m.gridItems = invalid then
        m.gridMessage.text = failure + "  Press OK to try again."
        m.gridMessage.visible = true
    end if
end sub

sub onGridLoaded(event as Object)
    if m.gridLoader = invalid then return
    if not m.gridLoader.isSameNode(event.getRoSGNode()) then return
    payload = m.gridLoader.payload
    if payload = "" then return
    cancelGridLoader()
    learnWait()
    endWait()
    if not m.gridActive then return
    data = ParseJson(payload)
    if data = invalid then return
    if stringValue(data, "section") <> m.gridSection then return

    batch = CreateObject("roSGNode", "ContentNode")
    items = data.items
    if items = invalid then items = []
    for each item in items
        addItem(batch, item, stringValue(item, "kind"), m.gridSection)
    end for
    m.gridTotal = data.total
    if data.letters <> invalid then m.gridLetters = data.letters
    print "[Orion Grid] section="; m.gridSection; " page="; data.page; " items="; batch.getChildCount(); " total="; m.gridTotal
    m.gridMessage.visible = false

    if m.gridRequestHow = "replace" or m.gridItems = invalid then
        m.gridItems = batch
        m.gridFirstPage = data.page
        m.gridLastPage = data.page
        m.gridIndex = m.gridRequestPosition - data.page * 100
        if m.gridIndex >= batch.getChildCount() then m.gridIndex = batch.getChildCount() - 1
        if m.gridIndex < 0 then m.gridIndex = 0
        m.gridTopRow = Int(m.gridIndex / 10)
        if batch.getChildCount() = 0 then
            m.gridMessage.text = "Nothing here yet. Press Back."
            m.gridMessage.visible = true
        end if
    else if m.gridRequestHow = "append" then
        if batch.getChildCount() = 0 then
            m.gridTotal = m.gridFirstPage * 100 + m.gridItems.getChildCount()
        else
            m.gridItems.appendChildren(batch.getChildren(-1, 0))
            m.gridLastPage = data.page
        end if
    else if m.gridRequestHow = "prepend" then
        added = batch.getChildCount()
        m.gridItems.insertChildren(batch.getChildren(-1, 0), 0)
        m.gridFirstPage = data.page
        m.gridIndex = m.gridIndex + added
        m.gridTopRow = m.gridTopRow + Int(added / 10)
    end if

    waiting = m.gridWaitingMove
    m.gridWaitingMove = 0
    if waiting <> 0 then
        moveGrid(waiting)
    else
        showGridRow()
        renderGrid()
        prefetchGrid()
        scheduleCardTrailer()
    end if
end sub

function gridHasMore() as Boolean
    if m.gridItems = invalid then return false
    return m.gridFirstPage * 100 + m.gridItems.getChildCount() < m.gridTotal
end function

' Fetch the next or previous page before the viewer reaches the edge.
sub prefetchGrid()
    if m.gridItems = invalid or m.gridLoader <> invalid then return
    row = Int(m.gridIndex / 10)
    lastRow = Int((m.gridItems.getChildCount() - 1) / 10)
    if row >= lastRow - 4 and gridHasMore() then
        requestGridPage(m.gridLastPage + 1, "append", 0)
    else if row <= 2 and m.gridFirstPage > 0 then
        requestGridPage(m.gridFirstPage - 1, "prepend", 0)
    end if
end sub

sub showGridRow()
    row = Int(m.gridIndex / 10)
    if row < m.gridTopRow then m.gridTopRow = row
    if row > m.gridTopRow + 3 then m.gridTopRow = row - 3
    if m.gridTopRow < 0 then m.gridTopRow = 0
end sub

sub moveGrid(delta as Integer)
    if m.gridItems = invalid then return
    count = m.gridItems.getChildCount()
    target = m.gridIndex + delta
    if target < 0 then
        if m.gridFirstPage > 0 then
            m.gridWaitingMove = delta
            requestGridPage(m.gridFirstPage - 1, "prepend", 0)
        end if
        return
    end if
    if target >= count then
        if gridHasMore() then
            m.gridWaitingMove = delta
            requestGridPage(m.gridLastPage + 1, "append", 0)
            return
        end if
        ' A short last row: land on its final title.
        if Int((count - 1) / 10) <= Int(m.gridIndex / 10) then return
        target = count - 1
    end if
    m.gridIndex = target
    showGridRow()
    renderGrid()
    prefetchGrid()
    scheduleCardTrailer()
end sub

function gridLetterAt(position as Integer) as Integer
    found = 0
    for index = 0 to m.gridChars.Count() - 1
        start = m.gridLetters[m.gridChars[index]]
        if start <> invalid then
            if start <= position then found = index
        end if
    end for
    return found
end function

sub renderGrid()
    count = 0
    if m.gridItems <> invalid then count = m.gridItems.getChildCount()
    for slot = 0 to 39
        tile = m.gridTiles[slot]
        index = m.gridTopRow * 10 + slot
        if index < count then
            node = m.gridItems.getChild(index)
            same = false
            if tile.itemContent <> invalid then same = tile.itemContent.isSameNode(node)
            if not same then tile.itemContent = node
            tile.selected = index = m.gridIndex and not m.gridRailActive and m.gridTab < 0
            tile.visible = true
        else
            tile.visible = false
        end if
    end for

    item = gridCurrentItem()
    m.gridFocusLabel.text = ""
    m.gridCountLabel.text = ""
    if item <> invalid then
        name = item.title
        if item.shortDescriptionLine1 <> "" then name = name + "   •   " + item.shortDescriptionLine1
        m.gridFocusLabel.text = name
        m.gridCountLabel.text = (gridPosition() + 1).ToStr() + " of " + m.gridTotal.ToStr()
    end if
    renderGridRail()
end sub

sub renderGridRail()
    available = m.gridLetters.Count() > 0
    m.gridRailGroup.visible = available
    m.gridRailMark.visible = available
    if not available then return
    current = gridLetterAt(gridPosition())
    if m.gridRailActive then current = m.gridRailIndex
    for index = 0 to m.gridRailLabels.Count() - 1
        color = "0x555C6AFF"
        if m.gridLetters[m.gridChars[index]] <> invalid then color = "0xE6E9F2FF"
        if index = current and m.gridRailActive then color = "0x111315FF"
        m.gridRailLabels[index].color = color
    end for
    m.gridRailMark.translation = [1217, 72 + current * 23]
    if m.gridRailActive then
        m.gridRailMark.color = "0xFFFFFFFF"
    else
        m.gridRailMark.color = "0x5B8CFF66"
    end if
end sub

sub stepGridRail(direction as Integer)
    index = m.gridRailIndex + direction
    while index >= 0 and index < m.gridChars.Count()
        if m.gridLetters[m.gridChars[index]] <> invalid then
            m.gridRailIndex = index
            renderGrid()
            return
        end if
        index = index + direction
    end while
end sub

sub jumpToGridLetter()
    start = m.gridLetters[m.gridChars[m.gridRailIndex]]
    if start = invalid then return
    m.gridRailActive = false
    m.gridWaitingMove = 0
    first = m.gridFirstPage * 100
    if m.gridItems <> invalid then
        if start >= first and start < first + m.gridItems.getChildCount() then
            m.gridIndex = start - first
            m.gridTopRow = Int(m.gridIndex / 10)
            renderGrid()
            prefetchGrid()
            scheduleCardTrailer()
            return
        end if
    end if
    cancelGridLoader()
    m.gridItems = invalid
    m.gridFirstPage = Int(start / 100)
    m.gridIndex = 0
    m.gridTopRow = 0
    renderGrid()
    m.gridMessage.text = "Loading..."
    m.gridMessage.visible = true
    requestGridPage(Int(start / 100), "replace", start)
end sub

sub selectGridItem()
    item = gridCurrentItem()
    if item = invalid then return
    m.gridNextTitle = item.title
    activateItem(item)
    m.gridNextTitle = ""
    if m.gridActive and not m.video.visible then
        ' The loader moves focus to the top menu; the grid keeps the remote.
        m.navActive = false
        m.top.setFocus(true)
    end if
end sub

function gridKey(key as String) as Boolean
    ' A show or video is still being fetched.
    if m.loader <> invalid then
        if key = "back" then
            cancelLoader()
            if m.currentView = "episodes" and m.backStack.Count() > 0 then m.backStack.Pop()
            m.currentView = "grid"
            focusGrid()
        end if
        return true
    end if
    if key = "options" then
        openSettingsDialog()
        return true
    end if

    if gridTabKey(key) then return true

    if m.gridRailActive then
        if key = "up" then
            stepGridRail(-1)
        else if key = "down" then
            stepGridRail(1)
        else if LCase(key) = "ok" then
            jumpToGridLetter()
        else if key = "left" or key = "back" then
            m.gridRailActive = false
            renderGrid()
        end if
        return true
    end if

    if key = "back" then
        exitGrid()
        return true
    end if
    if m.gridItems = invalid then
        if LCase(key) = "ok" and m.gridLoader = invalid then
            requestGridPage(m.gridFirstPage, "replace", m.gridFirstPage * 100)
        else if key = "up" then
            leaveGridTop()
        end if
        return true
    end if

    column = m.gridIndex mod 10
    if key = "left" then
        if column > 0 then moveGrid(-1) else openSideMenu()
    else if key = "right" then
        if column < 9 and m.gridIndex < m.gridItems.getChildCount() - 1 then
            moveGrid(1)
        else if m.gridLetters.Count() > 0 then
            m.gridRailActive = true
            m.gridRailIndex = gridLetterAt(gridPosition())
            renderGrid()
        end if
    else if key = "down" then
        moveGrid(10)
    else if key = "up" then
        if m.gridIndex < 10 and m.gridFirstPage = 0 then
            leaveGridTop()
        else
            moveGrid(-10)
        end if
    else if LCase(key) = "ok" or key = "play" then
        selectGridItem()
    end if
    return true
end function
