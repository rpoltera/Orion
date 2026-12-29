' The upper right of the guide's banner: the wide picture of the show that is on, then the channel itself, live.

sub initGuidePicture()
    m.banner = m.top.findNode("banner")
    m.banner.observeField("failedPicture", "onBannerPictureFailed")
    m.banner.observeField("videoState", "onChannelVideo")
    m.tuneDelay = m.top.findNode("tuneDelay")
    m.tuneDelay.observeField("fire", "tuneIn")
    m.top.observeField("focusedChild", "followChannel")
    m.failedPictures = {}
    m.failedPictures.SetModeCaseSensitive()
    m.shownPicture = ""
    m.tuned = ""
    m.tuner = invalid
end sub

sub showGuidePicture(show as Object)
    picture = ""
    for each address in [textOf(show, "backdrop"), textOf(show, "icon")]
        address = imageAddress(address)
        if picture = "" and not m.failedPictures.DoesExist(address) then picture = address
    end for
    color = textOf(show, "artColor")
    if m.shownPicture = picture + color then return
    m.shownPicture = picture + color
    m.banner.art = { picture: picture, color: color }
end sub

' A picture that would not load gives way to the next best one.
sub onBannerPictureFailed()
    print "[Orion Guide] no picture for "; m.heroTitle.text
    m.failedPictures[m.banner.failedPicture] = true
    showHero()
end sub

' ---- The channel, live ----

' The channel whose picture belongs in the banner, or "" while something else has the remote or the screen.
function channelToFollow() as String
    if m.top.quiet or not m.top.visible or not m.top.hasFocus() or m.channels.Count() = 0 then return ""
    return m.channels[m.row].id
end function

' The live picture starts once the highlight rests on a channel, and never outlasts it.
sub followChannel()
    channel = channelToFollow()
    if channel = m.tuned then return
    tuneOut()
    m.tuned = channel
    if channel <> "" then m.tuneDelay.control = "start"
end sub

sub tuneOut()
    m.tuneDelay.control = "stop"
    m.tuned = ""
    dropTuner()
    m.banner.videoUrl = ""
end sub

sub dropTuner()
    if m.tuner = invalid then return
    m.tuner.unobserveField("payload")
    m.tuner.control = "STOP"
    m.tuner = invalid
end sub

sub tuneIn()
    if m.tuned = "" then return
    m.tuner = CreateObject("roSGNode", "OrionLoadTask")
    m.tuner.serverUrl = m.top.server
    m.tuner.token = m.top.token
    m.tuner.mode = "channelPlay"
    m.tuner.mediaId = m.tuned
    m.tuner.observeField("payload", "onTuned")
    m.tuner.control = "RUN"
end sub

sub onTuned()
    if m.tuner = invalid then return
    answer = ParseJson(m.tuner.payload)
    dropTuner()
    if answer <> invalid and m.tuned = channelToFollow() then m.banner.videoUrl = answer.url
end sub

' A channel that stops keeps its still picture until the highlight comes back to it.
sub onChannelVideo()
    if m.banner.videoState <> "playing" then m.banner.videoUrl = ""
end sub
