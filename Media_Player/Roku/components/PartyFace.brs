' Two posters take turns, so the old picture stays until the new one is there.
sub init()
    m.pictures = [m.top.findNode("pictureA"), m.top.findNode("pictureB")]
    m.shown = 0
    m.loading = false
    m.pictures[0].observeField("loadStatus", "onPicture")
    m.pictures[1].observeField("loadStatus", "onPicture")
end sub

sub showName()
    m.top.findNode("caption").text = m.top.name
    m.top.findNode("letter").text = UCase(Left(m.top.name, 1))
end sub

sub showCamera()
    if m.top.camera then return
    m.loading = false
    for each picture in m.pictures
        picture.opacity = 0.0
        picture.uri = ""
    end for
end sub

' A slow connection skips pictures instead of never finishing one.
sub showPicture()
    if m.loading or not m.top.camera then return
    m.loading = true
    m.pictures[1 - m.shown].uri = m.top.picture
end sub

sub onPicture(event as Object)
    waiting = m.pictures[1 - m.shown]
    if not waiting.isSameNode(event.getRoSGNode()) then return
    if event.getData() = "ready" then
        waiting.opacity = 1.0
        m.pictures[m.shown].opacity = 0.0
        m.shown = 1 - m.shown
    end if
    if event.getData() = "ready" or event.getData() = "failed" then m.loading = false
end sub
