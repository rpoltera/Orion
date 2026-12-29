sub init()
    for each id in ["page", "trailer", "art", "artFade", "info", "artDelay"]
        m[id] = m.top.findNode(id)
    end for
    m.trailer.observeField("state", "onVideoState")
    m.art.observeField("loadStatus", "onArtStatus")
    m.artDelay.observeField("fire", "showItemArt")
    m.top.wordsPlace = [76, 338]
    arrange()
    paint("")
end sub

sub arrange()
    width = Int(m.top.pictureHeight * 16 / 9)
    for each node in [m.trailer, m.art, m.artFade]
        node.translation = [1280 - width, 0]
        node.width = width
        node.height = m.top.pictureHeight
    end for
    m.page.height = m.top.pageHeight
    m.info.translation = m.top.wordsPlace
end sub

sub showItem()
    item = m.top.item
    m.artDelay.control = "stop"
    if item = invalid then return
    m.wordsWait = not isSingleMove()
    m.artDelay.duration = 0.25
    if m.wordsWait then m.artDelay.duration = 0.4 else showItemWords(item)
    m.artDelay.control = "start"
end sub

sub showItemWords(item as Object)
    heading = item.heading
    if heading = "" then heading = item.title
    subheading = item.subheading
    facts = item.facts
    if isRecording(item) then
        subheading = item.shortDescriptionLine1
        facts = item.musicAlbum
    else if facts = "" and item.heading = "" then
        facts = item.shortDescriptionLine1
    end if
    description = item.orionDescription
    if description = item.shortDescriptionLine1 then description = ""
    m.top.words = { heading: heading, subheading: subheading, facts: facts, left: item.timeLeft, rating: item.orionRating, description: description, people: item.people }
end sub

sub showItemArt()
    item = m.top.item
    if item = invalid then return
    if m.wordsWait then showItemWords(item)
    m.wordsWait = false
    ' Portrait art is no banner picture; the cover of a song or a music video is.
    picture = item.orionBackdrop
    if picture = "" and isRecording(item) then picture = item.hdPosterUrl
    m.top.art = { picture: picture, color: item.artColor }
end sub

sub showWords()
    info = { heading: "", subheading: "", logo: "", facts: "", left: "", rating: "", score: "", description: "", people: "" }
    info.Append(m.top.words)
    m.info.info = info
end sub

sub showArt()
    m.art.uri = m.top.art.picture
    paint(m.top.art.color)
end sub

sub onArtStatus()
    if m.art.loadStatus = "failed" and m.art.uri <> "" then m.top.failedPicture = m.art.uri
end sub

sub paint(color as String)
    if color = "" then color = "17233F"
    pageColor = "0x" + color + "FF"
    m.page.color = pageColor
    m.artFade.blendColor = pageColor
    m.top.pageColor = pageColor
end sub

sub showVideo()
    m.trailer.control = "stop"
    m.art.visible = true
    m.trailer.visible = m.top.videoUrl <> ""
    if m.top.videoUrl = "" then
        m.trailer.content = invalid
        return
    end if
    m.trailer.content = previewContent(m.top.videoUrl)
    m.trailer.control = "play"
end sub

' The picture covers the video until there is something to see.
sub onVideoState()
    if m.top.videoUrl = "" then return
    state = m.trailer.state
    if state = "playing" then m.art.visible = false
    if state = "finished" or state = "error" then m.art.visible = true
    if state = "playing" or state = "finished" or state = "error" then m.top.videoState = state
end sub
