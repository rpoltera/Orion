' Music uses the existing, working audio URL and Video decoder.
' Keep its queue separate from the music-video autoplay queue.
sub startMusicQueue(item as Object)
    m.returnToGuide = false
    m.musicQueue = []
    m.musicIndex = -1
    seen = {}
    rows = []
    if m.gridActive and m.gridItems <> invalid then
        rows.Push(m.gridItems)
    else if m.shelfContent <> invalid then
        for r = 0 to m.shelfContent.getChildCount() - 1
            rows.Push(m.shelfContent.getChild(r))
        end for
    end if
    for each row in rows
            for n = 0 to row.getChildCount() - 1
                track = row.getChild(n)
                if track.orionKind = "music" and track.mediaId <> "" then
                    if not seen.DoesExist(track.mediaId) then
                        if track.mediaId = item.mediaId then m.musicIndex = m.musicQueue.Count()
                        seen[track.mediaId] = true
                        m.musicQueue.Push(track)
                    end if
                end if
            end for
    end for
    if m.musicIndex < 0 then
        m.musicQueue.Unshift(item)
        m.musicIndex = 0
    end if
    m.musicQueueLoading = false
    m.musicQueueTotal = m.musicQueue.Count()
    m.musicQueueNextPage = 0
    if m.isHub and m.currentSection = "music" then
        m.musicQueueTotal = m.hubTotal
        m.musicQueueNextPage = m.hubNextPage
    else if m.gridActive and m.gridSection = "music" then
        ' Grid pages hold 100 tracks, the same size the queue asks for.
        m.musicQueueTotal = m.gridTotal - m.gridFirstPage * 100
        m.musicQueueNextPage = m.gridLastPage + 1
    end if
    clearMusicVideoAutoplay()
    m.musicActive = true
    m.musicControlIndex = 1
    playMusicIndex(m.musicIndex)
end sub

sub playMusicIndex(index as Integer)
    if index < 0 or index >= m.musicQueue.Count() then return
    m.musicStarting = true
    m.musicEnded = false
    m.musicIndex = index
    track = m.musicQueue[index]
    ' Detach before stopping to avoid a previous track's completion advancing twice.
    m.video.unobserveField("state")
    m.video.control = "stop"
    m.video.enableUI = false
    m.musicScreen.visible = true
    m.musicArt.uri = track.hdPosterUrl
    m.musicTitle.text = track.title
    m.musicSubtitle.text = track.shortDescriptionLine1
    m.musicCount.text = "Track " + (index + 1).ToStr() + " of " + m.musicQueue.Count().ToStr()
    m.musicStatus.text = "Loading..."
    m.musicTime.text = "0:00"
    m.video.observeField("state", "onVideoState")
    startPlayback(track, appendToken(normalizeServer(m.top.serverUrl) + "/api/roku/audio/" + track.mediaId), "mp3")
    m.video.setFocus(false)
    m.top.setFocus(true)
    renderMusicControls()
end sub

function moveMusic(direction as Integer) as Boolean
    nextIndex = m.musicIndex + direction
    if nextIndex < 0 then return false
    if nextIndex >= m.musicQueue.Count() then
        if direction <= 0 or m.musicQueue.Count() >= m.musicQueueTotal then return false
        if not m.musicQueueLoading then
            m.musicQueueLoading = true
            m.musicStatus.text = "Loading next tracks..."
            startLoader("queuePage", "music", m.musicQueueNextPage, "", "", "")
        end if
        return true
    end if
    playMusicIndex(nextIndex)
    return true
end function

sub appendMusicQueuePage(data as Object)
    if not m.musicActive or not m.musicQueueLoading then return
    m.musicQueueLoading = false
    if data.page <> m.musicQueueNextPage then return
    items = data.items
    if items = invalid or items.Count() = 0 then
        m.musicQueueTotal = m.musicQueue.Count()
        m.musicEnded = true
        m.musicStatus.text = "Queue finished. Select Play to replay."
        return
    end if
    for each item in items
        track = CreateObject("roSGNode", "ContentNode")
        track.addFields({ mediaId: "", orionKind: "music" })
        track.mediaId = stringValue(item, "id")
        track.title = stringValue(item, "title")
        track.shortDescriptionLine1 = stringValue(item, "subtitle")
        track.hdPosterUrl = imageUrl(stringValue(item, "thumbnail"))
        m.musicQueue.Push(track)
    end for
    m.musicQueueTotal = data.total
    m.musicQueueNextPage = m.musicQueueNextPage + 1
    playMusicIndex(m.musicIndex + 1)
end sub

sub toggleMusic()
    if m.musicEnded or m.video.state = "error" then
        playMusicIndex(m.musicIndex)
    else if m.video.state = "playing" then
        m.video.control = "pause"
    else if m.video.state = "paused" then
        m.video.control = "resume"
    end if
end sub

sub onMusicState(state as String)
    if state = "playing" then
        m.musicStarting = false
        m.musicStatus.text = "Playing"
    else if state = "paused" then
        m.musicStatus.text = "Paused"
    else if state = "buffering" then
        m.musicStatus.text = "Loading..."
    else if state = "error" then
        m.musicStarting = false
        m.musicEnded = true
        m.musicStatus.text = "Playback error. Select Play to retry or Next to skip."
    else if state = "finished" then
        if m.musicStarting or m.musicEnded then return
        if not moveMusic(1) then
            m.musicEnded = true
            m.musicStatus.text = "Queue finished. Select Play to replay."
        end if
    end if
    renderMusicControls()
end sub

function musicClock(seconds as Float) as String
    if seconds < 0 then seconds = 0
    whole = Int(seconds)
    minutes = Int(whole / 60)
    remainder = whole Mod 60
    suffix = remainder.ToStr()
    if remainder < 10 then suffix = "0" + suffix
    return minutes.ToStr() + ":" + suffix
end function

sub onMusicPosition()
    if not m.musicActive then return
    label = musicClock(m.video.position)
    if m.video.duration > 0 then label = label + " / " + musicClock(m.video.duration)
    m.musicTime.text = label
end sub

sub renderMusicControls()
    labels = ["Previous", "Play", "Next", "Stop", "Back"]
    if m.video.state = "playing" and not m.musicEnded then labels[1] = "Pause"
    for i = 0 to 4
        m.top.findNode("musicControlLabel" + i.ToStr()).text = labels[i]
        tile = m.top.findNode("musicControlBg" + i.ToStr())
        if i = m.musicControlIndex then
            tile.color = "0x4169E1FF"
        else
            tile.color = "0x253149FF"
        end if
    end for
end sub

sub stopMusic()
    m.musicEnded = true
    m.musicStarting = false
    m.video.control = "stop"
    m.musicStatus.text = "Stopped. Select Play to restart."
    renderMusicControls()
end sub

sub activateMusicControl()
    if m.musicControlIndex = 0 then
        if not moveMusic(-1) then playMusicIndex(0)
    else if m.musicControlIndex = 1 then
        toggleMusic()
    else if m.musicControlIndex = 2 then
        if not moveMusic(1) then m.musicStatus.text = "Last track in queue"
    else if m.musicControlIndex = 3 then
        stopMusic()
    else if m.musicControlIndex = 4 then
        closeVideo()
    end if
end sub

function musicKey(key as String) as Boolean
    if key = "back" then
        closeVideo()
    else if key = "left" then
        if m.musicControlIndex > 0 then m.musicControlIndex = m.musicControlIndex - 1
        renderMusicControls()
    else if key = "right" then
        if m.musicControlIndex < 4 then m.musicControlIndex = m.musicControlIndex + 1
        renderMusicControls()
    else if key = "rewind" then
        if not moveMusic(-1) then playMusicIndex(0)
    else if key = "fastforward" then
        if not moveMusic(1) then m.musicStatus.text = "Last track in queue"
    else if key = "OK" then
        activateMusicControl()
    else if key = "play" then
        toggleMusic()
    end if
    return true
end function
