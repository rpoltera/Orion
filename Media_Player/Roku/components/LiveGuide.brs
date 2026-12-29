sub init()
    m.HOUR_WIDTH = 293
    m.ROW_HEIGHT = 96
    m.VIEW_WIDTH = 1027
    m.VIEW_HEIGHT = 301
    m.HOUR_COUNT = 8
    for each id in ["heroCover", "heroText", "heroTitle", "heroLive", "heroWhen", "heroProgress", "heroProgressBar", "heroDescription", "gearRing", "heading", "count", "version", "hours", "blocks", "nowLine", "ring", "cells", "empty", "heroDelay", "minute"]
        m[id] = m.top.findNode(id)
    end for
    setFont(m.heroTitle, true, 36)
    setFont(m.heroLive, true, 20)
    setFont(m.heroWhen, false, 20)
    setFont(m.heroDescription, false, 20)
    setFont(m.heading, true, 29)
    setFont(m.count, false, 17)
    setFont(m.version, false, 17)
    setFont(m.empty, false, 21)
    m.version.text = "v" + CreateObject("roAppInfo").GetVersion()
    m.channels = []
    m.programs = {}
    m.guideStart = 0
    m.row = 0
    m.focusTime = 0
    m.onGear = false
    m.scrollX = 0
    m.scrollY = 0
    m.blockPool = []
    m.cellPool = []
    m.hourPool = []
    m.heroCover.observeField("loadStatus", "onCoverStatus")
    m.heroDelay.observeField("fire", "showHero")
    m.minute.observeField("fire", "onMinute")
    m.top.observeField("visible", "onShown")
    initGuidePicture()
end sub

sub setFont(label as Object, bold as Boolean, size as Integer)
    name = "font:SmallSystemFont"
    if bold then name = "font:SmallBoldSystemFont"
    label.font = name
    label.font.size = size
end sub

sub onShown()
    m.minute.control = "stop"
    if m.top.visible then m.minute.control = "start"
    followChannel()
end sub

sub showGuide()
    guide = m.top.guide
    if guide = invalid or guide.channels = invalid then
        m.channels = []
        m.programs = {}
        m.row = 0
        m.onGear = false
        tuneOut()
        return
    end if
    ' A refresh keeps the viewer on the channel they were on.
    keep = ""
    if m.channels.Count() > 0 then keep = m.channels[m.row].id
    m.channels = guide.channels
    m.programs = guide.programs
    m.guideStart = guide.startAt
    m.row = 0
    goToRow(keep)
    m.onGear = m.channels.Count() = 0
    m.focusTime = nowSeconds()
    m.count.text = m.channels.Count().ToStr() + " channels"
    m.empty.text = ""
    if m.channels.Count() = 0 then m.empty.text = "No channels are available right now."
    if keep = "" then m.scrollY = 0
    m.scrollX = 0
    draw()
end sub

sub goToRow(id as String)
    for index = 0 to m.channels.Count() - 1
        if m.channels[index].id = id then m.row = index
    end for
end sub

' The viewer went to another channel while watching.
sub onChannel()
    row = m.row
    goToRow(m.top.channel)
    if m.row = row then return
    m.onGear = false
    m.focusTime = nowSeconds()
    draw()
end sub

sub onMinute()
    if nowSeconds() >= m.guideStart + 3600 then m.top.stale = true
    placeNowLine()
    showHero()
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    pressed = LCase(key)
    if pressed = "ok" or pressed = "play" then
        if m.onGear then
            m.top.settingsChosen = true
        else
            tuneOut()
            m.top.chosen = m.row
        end if
        return true
    end if
    if pressed = "up" then
        if m.row = 0 then m.onGear = true else m.row = m.row - 1
    else if pressed = "down" then
        if m.onGear then
            if m.channels.Count() > 0 then m.onGear = false
        else if m.row < m.channels.Count() - 1 then
            m.row = m.row + 1
        end if
    else if pressed = "left" or pressed = "right" then
        if not m.onGear then moveInTime(pressed = "right")
    else if pressed = "rewind" or pressed = "fastforward" then
        moveRows(pressed = "fastforward")
    else
        return false
    end if
    draw()
    return true
end function

sub moveRows(down as Boolean)
    if m.onGear then return
    m.row = m.row - 5
    if down then m.row = m.row + 10
    if m.row >= m.channels.Count() then m.row = m.channels.Count() - 1
    if m.row < 0 then m.row = 0
end sub

' One show to the left or right.
sub moveInTime(forward as Boolean)
    shows = showsOn(m.row)
    index = focusedShow(shows)
    if forward then index = index + 1 else index = index - 1
    if index < 0 or index >= shows.Count() then return
    m.focusTime = shows[index].startAt
    if m.focusTime < m.guideStart then m.focusTime = m.guideStart
end sub

' What a channel shows during these eight hours; a channel without listings gets one long block, so it can still be watched.
function showsOn(row as Integer) as Object
    channel = m.channels[row]
    shows = m.programs[channel.id]
    if shows <> invalid and shows.Count() > 0 then return shows
    return [{ startAt: m.guideStart, endAt: m.guideStart + m.HOUR_COUNT * 3600, title: channel.name, noTimes: true }]
end function

' The show under the highlight: the one on at the chosen time, or the nearest before it.
function focusedShow(shows as Object) as Integer
    found = 0
    for index = 0 to shows.Count() - 1
        if shows[index].startAt <= m.focusTime then found = index
    end for
    return found
end function

' ---- Drawing ----

function timeToX(time as Integer) as Integer
    return Int((time - m.guideStart) * m.HOUR_WIDTH / 3600)
end function

' Where a show's block sits on the eight-hour strip.
function blockSpan(show as Object) as Object
    left = timeToX(show.startAt)
    if left < 0 then left = 0
    right = timeToX(show.endAt)
    if right > m.HOUR_COUNT * m.HOUR_WIDTH then right = m.HOUR_COUNT * m.HOUR_WIDTH
    if right < left + 53 then right = left + 53
    return { left: left, right: right }
end function

sub draw()
    m.gearRing.visible = m.onGear
    m.ring.visible = not m.onGear
    if m.channels.Count() > 0 then scrollToFocus()
    drawHours()
    drawRows()
    placeNowLine()
    m.heroDelay.control = "stop"
    if isSingleMove() then showHero() else m.heroDelay.control = "start"
    followChannel()
end sub

sub scrollToFocus()
    top = m.row * m.ROW_HEIGHT
    if top < m.scrollY then m.scrollY = top
    if top + m.ROW_HEIGHT > m.scrollY + m.VIEW_HEIGHT then m.scrollY = top + m.ROW_HEIGHT - m.VIEW_HEIGHT
    shows = showsOn(m.row)
    span = blockSpan(shows[focusedShow(shows)])
    if span.right > m.scrollX + m.VIEW_WIDTH then m.scrollX = span.right - m.VIEW_WIDTH
    if span.left < m.scrollX then m.scrollX = span.left
    m.ring.translation = [span.left - m.scrollX, top - m.scrollY + 8]
    m.ring.width = span.right - span.left
end sub

sub drawHours()
    for hour = 0 to m.HOUR_COUNT
        if m.hourPool.Count() <= hour then m.hourPool.Push(newHour())
        mark = m.hourPool[hour]
        mark.translation = [hour * m.HOUR_WIDTH - m.scrollX, 0]
        mark.getChild(1).text = clockText(m.guideStart + hour * 3600)
    end for
end sub

function newHour() as Object
    mark = m.hours.createChild("Group")
    line = mark.createChild("Rectangle")
    line.width = 1
    line.height = 40
    line.color = "0x1B2030FF"
    label = mark.createChild("Label")
    label.translation = [12, 0]
    label.height = 40
    label.vertAlign = "center"
    label.color = "0x8A93ABFF"
    setFont(label, false, 16)
    return mark
end function

sub drawRows()
    now = nowSeconds()
    firstRow = Int(m.scrollY / m.ROW_HEIGHT)
    lastRow = Int((m.scrollY + m.VIEW_HEIGHT - 1) / m.ROW_HEIGHT)
    if lastRow > m.channels.Count() - 1 then lastRow = m.channels.Count() - 1
    cells = 0
    blocks = 0
    for row = firstRow to lastRow
        y = row * m.ROW_HEIGHT - m.scrollY
        drawCell(cells, row, y)
        cells = cells + 1
        for each show in showsOn(row)
            span = blockSpan(show)
            if span.right > m.scrollX and span.left < m.scrollX + m.VIEW_WIDTH then
                drawBlock(blocks, show, span, y + 8, show.startAt <= now and show.endAt > now)
                blocks = blocks + 1
            end if
        end for
    end for
    hideFrom(m.cellPool, cells)
    hideFrom(m.blockPool, blocks)
end sub

sub hideFrom(pool as Object, first as Integer)
    for index = first to pool.Count() - 1
        pool[index].visible = false
    end for
end sub

sub drawCell(slot as Integer, row as Integer, y as Integer)
    if m.cellPool.Count() <= slot then m.cellPool.Push(newCell())
    cell = m.cellPool[slot]
    channel = m.channels[row]
    cell.visible = true
    cell.translation = [0, y]
    background = "0x07090FFF"
    if row = m.row and not m.onGear then background = "0x1A2030FF"
    cell.getChild(0).color = background
    cell.getChild(1).text = channel.number
    logo = channelLogo(channel)
    if cell.getChild(2).uri <> logo then cell.getChild(2).uri = logo
    name = cell.getChild(3)
    name.text = channel.name
    ' Without a picture the name moves over, as it does on the box.
    if logo = "" then
        name.translation = [61, 0]
        name.width = 173
    else
        name.translation = [139, 0]
        name.width = 108
    end if
end sub

function newCell() as Object
    cell = m.cells.createChild("Group")
    background = cell.createChild("Rectangle")
    background.width = 253
    background.height = 95
    number = cell.createChild("Label")
    number.translation = [19, 0]
    number.width = 34
    number.height = 95
    number.vertAlign = "center"
    number.color = "0x5B8CFFFF"
    setFont(number, true, 15)
    logo = cell.createChild("Poster")
    logo.translation = [57, 14]
    logo.loadDisplayMode = "scaleToFit"
    logo.loadWidth = 111
    logo.loadHeight = 101
    logo.width = 74
    logo.height = 67
    logo.observeField("loadStatus", "onLogoStatus")
    name = cell.createChild("Label")
    name.height = 95
    name.vertAlign = "center"
    name.wrap = true
    name.maxLines = 2
    name.color = "0xF2F4FAFF"
    setFont(name, true, 17)
    line = cell.createChild("Rectangle")
    line.translation = [0, 95]
    line.width = 1280
    line.height = 1
    line.color = "0x1B2030FF"
    return cell
end function

sub drawBlock(slot as Integer, show as Object, span as Object, y as Integer, onNow as Boolean)
    if m.blockPool.Count() <= slot then m.blockPool.Push(newBlock())
    block = m.blockPool[slot]
    block.visible = true
    block.translation = [span.left - m.scrollX, y]
    fill = block.getChild(0)
    fill.width = span.right - span.left - 1
    fill.blendColor = "0x121621FF"
    if onNow then fill.blendColor = "0x182036FF"
    ' The name stays readable when the start of a show has scrolled away.
    hidden = m.scrollX - span.left
    if hidden < 0 then hidden = 0
    width = span.right - span.left - hidden - 28
    ' What is on now carries its cover.
    cover = block.getChild(3)
    address = ""
    if onNow and width > 130 then address = imageAddress(textOf(show, "icon"))
    if m.failedPictures.DoesExist(address) then address = ""
    if cover.uri <> address then cover.uri = address
    cover.translation = [hidden + 8, 6]
    if address <> "" then
        hidden = hidden + 48
        width = width - 48
    end if
    times = "Live now"
    if show.noTimes <> true then times = clockText(show.startAt) + " – " + clockText(show.endAt)
    texts = [show.title, times]
    for index = 0 to 1
        label = block.getChild(index + 1)
        label.visible = width > 20
        if width > 20 then
            label.translation = [hidden + 16, 14 + index * 27]
            label.width = width
            label.text = texts[index]
        end if
    end for
end sub

function newBlock() as Object
    block = m.blocks.createChild("Group")
    fill = block.createChild("Poster")
    fill.uri = "pkg:/images/guide-block.9.png"
    fill.height = 80
    title = block.createChild("Label")
    title.color = "0xE6E9F2FF"
    setFont(title, true, 17)
    times = block.createChild("Label")
    times.color = "0x8A93ABFF"
    setFont(times, false, 15)
    cover = block.createChild("Poster")
    cover.width = 45
    cover.height = 68
    cover.loadWidth = 68
    cover.loadHeight = 102
    cover.loadDisplayMode = "scaleToFit"
    return block
end function

sub placeNowLine()
    x = timeToX(nowSeconds()) - m.scrollX
    m.nowLine.visible = m.channels.Count() > 0 and x >= 0
    m.nowLine.translation = [x, 0]
end sub

' ---- The banner: what the highlighted channel is showing right now ----

sub showHero()
    if m.channels.Count() = 0 then
        m.heroText.visible = false
        m.heroCover.uri = ""
        showGuidePicture({})
        return
    end if
    channel = m.channels[m.row]
    now = nowSeconds()
    show = showAt(showsOn(m.row), now)
    if show = invalid then show = { title: channel.name, noTimes: true }
    m.heroText.visible = true
    showGuidePicture(show)
    episode = textOf(show, "episode")
    left = 53
    width = 640
    if showCover(show, channel) then
        left = 253
        width = 480
    end if
    m.heroTitle.width = width
    m.heroDescription.width = width

    m.heroTitle.text = nameOfShow(show)
    y = Int(m.heroTitle.boundingRect().height) + 6
    m.heroLive.translation = [0, y]
    timed = show.noTimes <> true and show.endAt - show.startAt <= 43200
    m.heroWhen.text = ""
    if timed then
        ' The times come first: a long name may run out of room.
        if episode <> "" then episode = "  ·  " + episode
        m.heroWhen.text = "  ·  " + clockText(show.startAt) + " – " + clockText(show.endAt) + episode
    end if
    liveWidth = Int(m.heroLive.boundingRect().width)
    m.heroWhen.translation = [liveWidth, y]
    m.heroWhen.width = width - liveWidth
    y = y + 34
    m.heroProgress.visible = timed
    if timed then
        m.heroProgress.translation = [0, y]
        m.heroProgressBar.width = Int(427 * (now - show.startAt) / (show.endAt - show.startAt))
        y = y + 17
    end if
    m.heroDescription.text = textOf(show, "desc")
    m.heroDescription.translation = [0, y]
    ' A title of two lines leaves less room for the story.
    m.heroDescription.maxLines = 5
    if m.heroTitle.boundingRect().height > 60 then m.heroDescription.maxLines = 3
    if m.heroDescription.text <> "" then y = y + Int(m.heroDescription.boundingRect().height)
    ' The text sits in the middle of the banner, beside the picture.
    top = Int((306 - y) / 2)
    if top < 12 then top = 12
    m.heroText.translation = [left, top]
end sub

' The cover of the show, or the channel's own logo when the show has none. False when there is neither.
function showCover(show as Object, channel as Object) as Boolean
    cover = ""
    for each address in [textOf(show, "icon"), channel.logo]
        address = imageAddress(address)
        if cover = "" and not m.failedPictures.DoesExist(address) then cover = address
    end for
    if m.heroCover.uri <> cover then m.heroCover.uri = cover
    return cover <> ""
end function

sub onCoverStatus()
    if m.heroCover.loadStatus <> "failed" or m.heroCover.uri = "" then return
    m.failedPictures[m.heroCover.uri] = true
    showHero()
end sub

' A channel that only plays one show carries that show's own logo.
function channelLogo(channel as Object) as String
    shows = m.programs[channel.id]
    if shows <> invalid and shows.Count() > 1 then
        name = nameOfShow(shows[0])
        for each show in shows
            if textOf(show, "episode") = "" or nameOfShow(show) <> name then return imageAddress(channel.logo)
        end for
        address = imageAddress("/api/clearlogo-show/" + name.EncodeUriComponent())
        if not m.failedPictures.DoesExist(address) then return address
    end if
    return imageAddress(channel.logo)
end function

sub onLogoStatus(event as Object)
    logo = event.getRoSGNode()
    if event.getData() <> "failed" or Instr(1, logo.uri, "/api/clearlogo-show/") = 0 then return
    m.failedPictures[logo.uri] = true
    drawRows()
end sub

' ---- Small helpers ----

function nowSeconds() as Integer
    return CreateObject("roDateTime").AsSeconds()
end function

' 3PM, 3:30PM
function clockText(seconds as Integer) as String
    time = CreateObject("roDateTime")
    time.FromSeconds(seconds)
    time.ToLocalTime()
    hour = time.GetHours()
    half = "AM"
    if hour >= 12 then half = "PM"
    hour = hour Mod 12
    if hour = 0 then hour = 12
    minutes = ""
    if time.GetMinutes() > 0 then minutes = ":" + Right("0" + time.GetMinutes().ToStr(), 2)
    return hour.ToStr() + minutes + half
end function

function textOf(item as Object, key as String) as String
    value = item[key]
    if value = invalid then return ""
    return value.ToStr()
end function

' Only web and Orion addresses can be loaded by the TV. TMDB pictures come through Orion, already the right size.
function imageAddress(value as String) as String
    if value = "" then return ""
    if Left(value, 23) = "https://image.tmdb.org/" then return withToken(m.top.server + "/api/poster?u=" + value.EncodeUriComponent())
    if Left(value, 4) = "http" then return value
    if Left(value, 1) = "/" then return withToken(m.top.server + value)
    return ""
end function

function withToken(address as String) as String
    if m.top.token = "" then return address
    separator = "?"
    if Instr(1, address, "?") > 0 then separator = "&"
    return address + separator + "token=" + m.top.token
end function
