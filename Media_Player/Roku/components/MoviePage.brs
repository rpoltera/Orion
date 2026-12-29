' The page of a movie or an episode: what it is, then Watch. Selecting one opens
' this instead of starting it. What the shelf already knows shows at once; the
' cast, the languages and the qualities arrive from Orion a moment later.

sub initMoviePage()
    m.moviePage = m.top.findNode("moviePage")
    m.movieLoader = invalid
    m.trailerLoader = invalid
    m.movie = invalid
end sub

' Music videos play at once, one after another.
function hasPage(item as Object) as Boolean
    if item.orionKind = "movie" or item.orionKind = "episode" then return true
    return item.orionKind = "video" and Instr(1, LCase(item.section), "musicvideos") = 0
end function

sub openMoviePage(item as Object)
    hideMoviePage()
    stopPreview()
    hideFocusPopup()
    m.movie = noChoices()
    m.movie.Append({ mediaId: item.mediaId, title: item.title, showName: item.showName, resumeAt: 0, watched: false, listed: false, trailer: "", actions: [], button: 0, person: -1 })
    m.moviePage.info = {
        heading: firstOf([item.heading, item.title]), subheading: item.subheading, logo: item.logo
        facts: firstOf([item.facts, item.shortDescriptionLine1]), left: "", rating: item.orionRating, score: ""
        description: item.orionDescription, people: ""
    }
    m.moviePage.art = item.orionBackdrop
    m.moviePage.artColor = item.artColor
    m.moviePage.badges = []
    m.moviePage.people = []
    renderMovieButtons()
    m.moviePage.visible = true
    updateSideMenu()
    m.top.setFocus(true)
    requestMovieDetails()
    requestTrailer()
end sub

sub hideMoviePage()
    dropTask(m.movieLoader)
    dropTask(m.trailerLoader)
    m.movieLoader = invalid
    m.trailerLoader = invalid
    m.movie = invalid
    m.moviePage.visible = false
    m.moviePage.art = ""
    m.moviePage.people = []
    updateSideMenu()
end sub

' Back to the same place on the shelf or in the library.
sub leaveMoviePage()
    hideMoviePage()
    if m.pageActive or m.gridActive or not m.manualShelfFocus then
        focusCurrentView()
        return
    end if
    m.top.setFocus(true)
    if m.currentView = "home" then requestHomePreview()
    scheduleLibraryPreview()
end sub

' Asked again after every choice, because the choices depend on each other.
' Without an answer (an older Orion) the page keeps what it has, and Watch still works.
sub requestMovieDetails()
    dropTask(m.movieLoader)
    m.movieLoader = newTask("title", m.movie.mediaId)
    m.movieLoader.quality = m.movie.ask
    m.movieLoader.direct = m.directPlay
    m.movieLoader.audio = m.movie.askAudio
    m.movieLoader.subtitle = m.movie.askSubtitle
    m.movieLoader.cannotPlay = cannotPlay()
    m.movieLoader.observeField("payload", "onMovieDetails")
    m.movieLoader.control = "RUN"
end sub

sub requestTrailer()
    m.trailerLoader = newTask("libraryPreview", m.movie.mediaId)
    m.trailerLoader.showName = m.movie.showName
    m.trailerLoader.observeField("payload", "onTrailerFound")
    m.trailerLoader.control = "RUN"
end sub

sub onTrailerFound(event as Object)
    if m.movie = invalid or m.trailerLoader = invalid then return
    if not m.trailerLoader.isSameNode(event.getRoSGNode()) then return
    data = ParseJson(event.getData())
    m.movie.trailer = stringValue(data, "url")
    renderMovieButtons()
end sub

sub onMovieDetails(event as Object)
    if m.movie = invalid or m.movieLoader = invalid then return
    if not m.movieLoader.isSameNode(event.getRoSGNode()) then return
    data = ParseJson(event.getData())
    if data = invalid then return
    known = m.moviePage.info
    score = ""
    if Val(stringValue(data, "score")) > 0 then score = Int(Val(data.score.ToStr()) * 10 + 0.5).ToStr() + "%"
    people = ""
    if stringValue(data, "director") <> "" then people = "Directed by " + data.director
    m.moviePage.info = {
        heading: firstOf([stringValue(data, "heading"), known.heading]), subheading: firstOf([stringValue(data, "subheading"), known.subheading])
        logo: imageUrl(stringValue(data, "logo")), facts: firstOf([stringValue(data, "facts"), known.facts]), left: stringValue(data, "left")
        rating: stringValue(data, "rating"), score: score, description: firstOf([stringValue(data, "description"), known.description]), people: people
    }
    if m.moviePage.art = "" then m.moviePage.art = imageUrl(stringValue(data, "backdrop"))
    if stringValue(data, "artColor") <> "" then m.moviePage.artColor = data.artColor
    if m.moviePage.people.Count() = 0 then showCast(data.castCrew)
    ' A film just watched here knows its place better than Orion does.
    if m.movie.resumeAt = 0 then m.movie.resumeAt = intValue(data, "resumeAt")
    m.movie.watched = data.watched = true
    m.movie.listed = data.listed = true
    learnChoices(m.movie, data)
    m.moviePage.badges = badgesOf(m.movie)
    renderMovieButtons()
    ' Taking the subtitles out of a big file takes seconds: Orion starts before Watch is pressed.
    if m.movie.subtitle >= 0 then prepareSubtitles(m.movie.mediaId, m.movie.subtitle)
end sub

sub showCast(people as Dynamic)
    if type(people) <> "roArray" then return
    cast = []
    for each person in people
        cast.Push({ name: stringValue(person, "name"), role: stringValue(person, "role"), image: imageUrl(stringValue(person, "image")) })
    end for
    m.moviePage.people = cast
end sub

' The remote stays on the button it was on, whatever comes or goes before it.
sub renderMovieButtons()
    chosen = m.movie.actions[m.movie.button]
    buttons = []
    actions = []
    if m.movie.resumeAt > 0 then
        buttons.Push({ label: "Resume at " + clockText(m.movie.resumeAt), icon: "pkg:/images/icon-play.png" })
        actions.Push("resume")
        buttons.Push({ label: "Start over", icon: "pkg:/images/icon-restart.png" })
        actions.Push("start")
    else
        buttons.Push({ label: "Watch", icon: "pkg:/images/icon-play.png" })
        actions.Push("start")
    end if
    if m.movie.trailer <> "" then
        buttons.Push({ label: "Trailer", icon: "pkg:/images/icon-reel.png" })
        actions.Push("trailer")
    end if
    if m.movie.showName <> "" then
        buttons.Push(shuffleButton())
        actions.Push("shuffle")
    end if
    buttons.Push(watchlistButton(m.movie.listed, m.movie.showName <> ""))
    actions.Push("watchlist")
    seen = { label: "Mark as watched", icon: "pkg:/images/icon-seen.png" }
    if m.movie.watched then seen = { label: "Watched", icon: "pkg:/images/icon-seen.png", on: true }
    buttons.Push(seen)
    actions.Push("watched")
    buttons.Push({ label: "Settings", icon: "pkg:/images/icon-more.png" })
    actions.Push("settings")
    for index = 0 to actions.Count() - 1
        if m.movie.button > 0 and actions[index] = chosen then m.movie.button = index
    end for
    if m.movie.button >= actions.Count() then m.movie.button = 0
    m.movie.actions = actions
    m.moviePage.buttons = buttons
    showMoviePlace()
end sub

sub showMoviePlace()
    button = m.movie.button
    if m.movie.person >= 0 then button = -1
    m.moviePage.place = { button: button, person: m.movie.person }
end sub

function moviePageKey(key as String) as Boolean
    if not m.moviePage.visible or m.video.visible then return false
    if m.loader <> invalid and (m.loader.mode = "play" or m.loader.mode = "shuffle") then
        if key = "back" then cancelLoader()
        return true
    end if
    movie = m.movie
    if key = "back" then
        leaveMoviePage()
        return true
    end if
    if key = "options" then
        openTitleSettings()
    else if key = "play" then
        pressMovieButton(movie.actions[0])
    else if movie.person >= 0 then
        if key = "left" and movie.person > 0 then movie.person = movie.person - 1
        if key = "right" and movie.person < m.moviePage.people.Count() - 1 then movie.person = movie.person + 1
        if key = "up" then movie.person = -1
        showMoviePlace()
    else if key = "left" and movie.button = 0 then
        openSideMenu()
    else if key = "down" and m.moviePage.people.Count() > 0 then
        movie.person = 0
        showMoviePlace()
    else if LCase(key) = "ok" then
        pressMovieButton(movie.actions[movie.button])
    else
        if key = "left" then movie.button = movie.button - 1
        if key = "right" and movie.button < movie.actions.Count() - 1 then movie.button = movie.button + 1
        showMoviePlace()
    end if
    return true
end function

sub pressMovieButton(action as String)
    if action = "settings" then
        openTitleSettings()
    else if action = "watchlist" then
        m.movie.listed = not m.movie.listed
        sendWatchlist(m.movie.mediaId, m.movie.listed)
        renderMovieButtons()
    else if action = "watched" then
        m.movie.watched = not m.movie.watched
        m.movie.resumeAt = 0
        reportWatched(m.movie.mediaId, m.movie.watched)
        renderMovieButtons()
    else if action = "shuffle" then
        requestShuffle(m.movie.showName)
    else if action = "trailer" then
        m.playing = invalid
        clearMusicVideoAutoplay()
        startPlayback({ title: m.movie.title, mediaId: m.movie.mediaId }, m.movie.trailer, "mp4")
    else
        from = 0
        if action = "resume" then from = m.movie.resumeAt
        clearMusicVideoAutoplay()
        startVideoAt(m.movie, from, m.movie)
    end if
end sub

' Called as the video closes, so the page offers to carry on from there.
sub rememberMoviePlace()
    if m.movie = invalid or m.playing = invalid then return
    if m.playing.mediaId <> m.movie.mediaId then return
    m.movie.resumeAt = m.playing.from + Int(m.video.position)
    if m.video.state = "finished" or m.movie.resumeAt < 60 then m.movie.resumeAt = 0
    for each choice in ["askAudio", "askSubtitle", "audioTrack", "subtitle"]
        m.movie[choice] = m.playing[choice]
    end for
    m.movie.button = 0
    m.moviePage.badges = badgesOf(m.movie)
    renderMovieButtons()
end sub

function firstOf(texts as Object) as String
    for each text in texts
        if text <> "" then return text
    end for
    return ""
end function

function clockText(seconds as Integer) as String
    minutes = seconds \ 60
    return (minutes \ 60).ToStr() + ":" + Right("0" + (minutes mod 60).ToStr(), 2)
end function
