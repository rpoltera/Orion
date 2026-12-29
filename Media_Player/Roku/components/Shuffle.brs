' Shuffle: the episodes of a show in an order Orion picks, one after the other. The order goes along
' with the video that plays (m.playing), so it ends when that does.

function shuffleButton() as Object
    return { label: "Shuffle", icon: "pkg:/images/icon-shuffle.png" }
end function

sub requestShuffle(showName as String)
    stopPreview()
    cancelLoader()
    m.loader = newTask("shuffle", "")
    m.loader.showName = showName
    m.loader.observeField("payload", "onLibraryLoaded")
    m.loader.observeField("error", "onLibraryError")
    m.loader.control = "RUN"
    beginWait("shuffle", showName, invalid)
end sub

sub startShuffle(data as Object)
    clearMusicVideoAutoplay()
    playShuffled(data.items[0], data.items)
end sub

sub playShuffled(episode as Object, order as Object)
    startVideoPlayback({ mediaId: stringValue(episode, "id"), title: stringValue(episode, "title") })
    if m.playing <> invalid then m.playing.shuffled = order
end sub

' Orion names the episode that comes next in the show; here the next one of the shuffled order counts, without asking.
sub followShuffle()
    order = m.playing.shuffled
    if order = invalid then return
    m.playing.nextUp = invalid
    m.playing.autoplayNext = true
    for index = 0 to order.Count() - 2
        if stringValue(order[index], "id") = m.playing.mediaId then
            episode = order[index + 1]
            m.playing.nextUp = { id: stringValue(episode, "id"), title: stringValue(episode, "title"), heading: stringValue(episode, "subheading"), facts: stringValue(episode, "facts"), backdrop: stringValue(episode, "backdrop") }
            return
        end if
    end for
end sub
