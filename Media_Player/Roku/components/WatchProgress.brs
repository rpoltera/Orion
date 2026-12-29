' Tells Orion how far a movie or an episode has been watched, so Continue Watching
' and Resume are right here and in every other Orion app.

sub initWatchProgress()
    m.progressTimer = m.top.findNode("progressTimer")
    m.progressTimer.observeField("fire", "onProgressTick")
    m.progressTimer.control = "start"
    m.progressTask = invalid
    m.subtitleTask = invalid
end sub

sub onProgressTick()
    if m.video.visible and m.video.state = "playing" then reportPosition()
end sub

' Also called as the video closes. The first minute does not count as watching.
sub reportPosition()
    if m.playing = invalid or m.playing.started <> true then return
    if m.video.state = "finished" then
        reportWatched(m.playing.mediaId, true)
        return
    end if
    position = m.playing.from + Int(m.video.position)
    if position < 60 then return
    sendProgress(m.playing.mediaId, { position: position })
end sub

sub reportWatched(mediaId as String, watched as Boolean)
    sendProgress(mediaId, { watched: watched })
end sub

sub sendProgress(mediaId as String, report as Object)
    m.progressTask = newTask("progress", mediaId)
    m.progressTask.report = report
    m.progressTask.observeField("payload", "onProgressSaved")
    m.progressTask.control = "RUN"
end sub

' Only now would the pages get the new state from Orion.
sub onProgressSaved()
    m.watchVersion = m.watchVersion + 1
    if m.pageActive and not m.video.visible and not m.moviePage.visible then refreshPage()
end sub

sub prepareSubtitles(mediaId as String, track as Integer)
    dropTask(m.subtitleTask)
    m.subtitleTask = newTask("prepareSubtitles", mediaId)
    m.subtitleTask.subtitle = track.ToStr()
    m.subtitleTask.control = "RUN"
end sub

' ── Small requests beside the main loader ───────────────────────────────────
function newTask(mode as String, mediaId as String) as Object
    task = CreateObject("roSGNode", "OrionLoadTask")
    task.serverUrl = normalizeServer(m.top.serverUrl)
    task.token = m.token
    task.mode = mode
    task.mediaId = mediaId
    return task
end function

sub dropTask(task as Dynamic)
    if task = invalid then return
    task.unobserveField("payload")
    task.control = "STOP"
end sub
