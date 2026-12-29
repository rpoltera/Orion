sub init()
    m.top.functionName = "loadTask"
end sub

sub loadTask()
    m.requestFailure = ""
    m.refusal = ""
    base = normalizeServer(m.top.serverUrl)
    if base = "" then
        m.top.error = "Press * and enter your Orion server address."
        return
    end if

    mode = m.top.mode
    if mode = "checkServer" then
        checkServer(base)
    else if mode = "profiles" then
        loadProfiles(base)
    else if mode = "login" then
        login(base)
    else if mode = "episodes" then
        loadEpisodes(base)
    else if mode = "browse" then
        loadBrowse(base)
    else if mode = "library" then
        loadLibrary(base)
    else if mode = "hub" then
        loadHub(base)
    else if mode = "gridPage" then
        loadGridPage(base)
    else if mode = "hubPage" then
        loadHubPage(base)
    else if mode = "queuePage" then
        loadHubPage(base)
    else if mode = "guide" then
        loadGuide(base)
    else if mode = "search" then
        loadSearch(base)
    else if mode = "homePreview" then
        loadHomePreview(base)
    else if mode = "libraryPreview" then
        loadLibraryPreview(base)
    else if mode = "channelPlay" then
        loadChannelPlayback(base)
    else if mode = "play" then
        loadPlayback(base)
    else if mode = "title" then
        loadTitle(base)
    else if mode = "progress" then
        sendProgress(base)
    else if mode = "watchTime" then
        loadWatchTime(base)
    else if mode = "party" then
        askParty(base)
    else if mode = "markers" then
        loadMarkers(base)
    else if mode = "shuffle" then
        loadShuffle(base)
    else if mode = "watchlist" then
        postJson(base + "/api/watchlist", m.top.report)
        m.top.payload = FormatJson({ mode: "watchlist" })
    else if mode = "prepareSubtitles" then
        fetchJson(withToken(base + "/api/roku/subtitles/" + urlEscape(m.top.mediaId) + "/" + m.top.subtitle + "/ready", m.top.token))
    else
        loadHome(base)
    end if
end sub

' The rows of the TV Shows or the Movies page. An Orion without them still has the older page.
sub loadLibrary(base as String)
    data = fetchJson(withToken(base + "/api/roku/library?type=" + m.top.section, m.top.token))
    if data = invalid and m.requestFailure = "Orion returned HTTP 404." then
        m.requestFailure = ""
        loadHub(base)
        return
    end if
    if data = invalid or data.rows = invalid then
        m.top.error = requestError("Could not load " + sectionLabel(m.top.section) + ".")
        return
    end if
    m.top.payload = FormatJson({ mode: "library", section: m.top.section, rows: data.rows })
end sub

sub sendProgress(base as String)
    answer = postJson(base + "/api/roku/progress/" + urlEscape(m.top.mediaId), m.top.report)
    if answer <> invalid then m.top.payload = FormatJson({ mode: "progress" })
end sub

sub loadHub(base as String)
    mediaType = m.top.section
    categorySection = ""
    collectionSection = ""
    networkSection = ""
    if mediaType = "movies" then
        categorySection = "genres:movies"
        collectionSection = "collections"
        networkSection = "networks:movies"
    else if mediaType = "tvShows" then
        categorySection = "genres:tvShows"
        collectionSection = "collections"
        networkSection = "networks:tvShows"
    else if mediaType = "music" then
        categorySection = "genres:music"
    end if

    ' Opening a library needs only its first page. The other rows are asked for
    ' at the same time, and are left out when they are slow.
    pages = fetchTogether([
        hubRequest(base, mediaType, 100, pageWait())
        hubRequest(base, categorySection, 40, 5000)
        hubRequest(base, collectionSection, 40, 5000)
        hubRequest(base, networkSection, 40, 5000)
    ])
    media = pages[0]
    if media = invalid then
        m.top.error = requestError("Could not load " + sectionLabel(mediaType) + ".")
        return
    end if

    m.top.payload = FormatJson({
        mode: "hub"
        section: mediaType
        mediaType: mediaType
        categorySection: categorySection
        items: pageItems(media)
        total: pageTotal(media)
        nextPage: 1
        collections: pageItems(pages[2])
        networks: pageItems(pages[3])
        categories: pageItems(pages[1])
    })
end sub

function hubRequest(base as String, section as String, limit as Integer, patience as Integer) as Object
    if section = "" then return { url: "", patience: 0 }
    return { url: withToken(base + "/api/roku/browse?section=" + urlEscape(section) + "&page=0&limit=" + limit.ToStr(), m.top.token), patience: patience }
end function

sub loadGridPage(base as String)
    section = m.top.section
    page = m.top.page
    data = fetchJson(withToken(base + "/api/roku/browse?section=" + urlEscape(section) + "&page=" + page.ToStr() + "&limit=100", m.top.token))
    if data = invalid then
        m.top.error = requestError("Could not load " + sectionLabel(section) + ".")
        return
    end if
    items = data.items
    if items = invalid then items = []
    total = data.total
    if total = invalid then total = items.Count()
    m.top.payload = FormatJson({ section: section, page: page, items: items, total: total, letters: data.letters })
end sub

sub loadHubPage(base as String)
    section = m.top.section
    page = m.top.page
    data = fetchPage(withToken(base + "/api/roku/browse?section=" + urlEscape(section) + "&page=" + page.ToStr() + "&limit=100", m.top.token))
    if data = invalid then
        m.top.error = requestError("Could not load more " + sectionLabel(section) + ".")
        return
    end if
    m.top.payload = FormatJson({ mode: m.top.mode, section: section, page: page, items: pageItems(data), total: pageTotal(data) })
end sub

sub loadSearch(base as String)
    query = m.top.showName.Trim()
    if query = "" then
        m.top.payload = FormatJson({ mode: "search", section: "search", page: 0, limit: 100, total: 0, items: [] })
        return
    end if
    data = fetchJson(withToken(base + "/api/roku/search?query=" + urlEscape(query), m.top.token))
    if data = invalid then
        m.top.error = requestError("Could not search Orion.")
        return
    end if
    items = pageItems(data)
    total = pageTotal(data)
    m.top.payload = FormatJson({ mode: "search", section: "search", page: 0, limit: 100, total: total, items: items })
end sub

sub loadHomePreview(base as String)
    data = fetchJson(withToken(base + "/api/tv-trailers-random", m.top.token))
    if data = invalid then
        m.top.payload = FormatJson({ mode: "preview", url: "", previewKind: "home", showName: "" })
        return
    end if
    trailer = data.trailer
    if trailer = invalid then
        m.top.payload = FormatJson({ mode: "preview", url: "", previewKind: "home", showName: "" })
        return
    end if
    url = stringValue(trailer, "url")
    showName = stringValue(trailer, "showName")
    if showName = "" then showName = stringValue(trailer, "title")
    if showName = "" then showName = stringValue(trailer, "seriesTitle")
    if showName = "" then showName = stringValue(trailer, "name")
    ' Some installed Orion server builds only put the show name inside the
    ' trailer URL. Recover it there so the Roku hero never loses the title.
    if showName = "" then showName = urlParameter(url, "showName")
    lookupShowName = urlParameter(url, "showName")
    if lookupShowName = "" then lookupShowName = showName
    if Left(url, 1) = "/" then url = base + url
    m.top.payload = FormatJson({
        mode: "preview"
        url: url
        previewKind: "home"
        showName: showName
        title: stringValue(trailer, "title")
        seriesTitle: stringValue(trailer, "seriesTitle")
        folderName: stringValue(trailer, "folderName")
        lookupShowName: lookupShowName
        year: stringValue(trailer, "year")
        subtitle: stringValue(trailer, "subtitle")
        description: stringValue(trailer, "description")
        rating: stringValue(trailer, "rating")
        thumbnail: stringValue(trailer, "thumbnail")
    })
end sub

sub loadLibraryPreview(base as String)
    showName = m.top.showName
    if showName = "" then
        endpoint = "/api/trailers/" + urlEscape(m.top.mediaId)
    else
        ' Only what Orion already has: looking for a new one on the web is no job for a highlighted card.
        endpoint = "/api/tv-trailers/" + urlEscape(showName) + "?cachedOnly=1"
    end if
    data = fetchJsonWithTimeout(withToken(base + endpoint, m.top.token), 5000)
    url = ""
    if data <> invalid and data.trailers <> invalid then
        for each trailer in data.trailers
            url = stringValue(trailer, "url")
            if url <> "" then exit for
        end for
    end if
    if url = "" and m.top.scenes then
        url = stringValue(fetchJsonWithTimeout(withToken(base + "/api/roku/scenes/" + urlEscape(m.top.mediaId), m.top.token), 8000), "url")
    end if
    if Left(url, 1) = "/" then url = base + url
    if Left(url, Len(base) + 1) = base + "/" and Instr(1, url, "?token=") = 0 and Instr(1, url, "&token=") = 0 then
        url = withToken(url, m.top.token)
    end if
    m.top.payload = FormatJson({ mode: "preview", previewKind: "library", url: url })
end sub

sub loadChannelPlayback(base as String)
    if m.top.mediaId = "" then
        m.top.error = "This channel is missing its Orion id."
        return
    end if
    watchUrl = base + "/api/sf/channels/" + urlEscape(m.top.mediaId) + "/watch"
    result = postJsonWithTimeout(watchUrl + "?wait=1", {}, 35000)
    if result = invalid and m.requestFailure = "Orion returned HTTP 503." then
        ' Use the same startup request as the web player if the ready check times out.
        result = postJson(watchUrl, {})
    end if
    if result = invalid then
        m.top.error = requestError("Orion could not start this channel.")
        return
    end if
    playlist = stringValue(result, "hlsUrl")
    if playlist = "" then
        m.top.error = "Orion did not return a channel playlist."
        return
    end if
    if Left(playlist, 1) = "/" then playlist = base + playlist
    m.top.payload = FormatJson({ mode: "play", url: playlist, live: true, channel: m.top.mediaId, tuneStatic: result.staticOnTune = true })
end sub

' Eight hours of every channel, from the top of this hour, as the live guide shows them.
sub loadGuide(base as String)
    clock = CreateObject("roDateTime")
    startAt = clock.AsSeconds()
    clock.ToLocalTime()
    startAt = startAt - clock.GetMinutes() * 60 - clock.GetSeconds()
    span = "from=" + startAt.ToStr() + "000&to=" + (startAt + 8 * 3600).ToStr() + "000"
    pages = fetchTogether([
        { url: withToken(base + "/api/sf/channels?light=1", m.top.token), patience: pageWait() }
        { url: withToken(base + "/api/sf/schedule?" + span, m.top.token), patience: pageWait() }
    ])
    if type(pages[0]) <> "roArray" then
        m.top.error = requestError("Could not load Live TV channels.")
        return
    end if
    channels = []
    for each channel in pages[0]
        if channel.active <> false then
            channels.Push({
                id: stringValue(channel, "id")
                number: stringValue(channel, "num")
                name: stringValue(channel, "name")
                logo: stringValue(channel, "logoUrl")
            })
        end if
    end for
    sortChannelsByNumber(channels)
    ' Without listings every channel is still there to watch.
    programs = {}
    if type(pages[1]) = "roArray" then
        for each entry in pages[1]
            if entry.channel <> invalid and entry.programs <> invalid then programs[stringValue(entry.channel, "id")] = guideShows(entry.programs)
        end for
    end if
    m.top.payload = FormatJson({ mode: "guide", startAt: startAt, channels: channels, programs: programs })
end sub

function guideShows(programs as Object) as Object
    shows = []
    for each program in programs
        if program.start <> invalid and program["end"] <> invalid then
            ' The TV has no picture for this symbol.
            title = stringValue(program, "title").Replace(Chr(128308) + " ", "")
            parts = titleParts(title)
            shows.Push({
                startAt: Int(program.start / 1000)
                endAt: Int(program["end"] / 1000)
                title: title
                name: parts.name
                desc: Left(stringValue(program, "desc"), 320)
                icon: showPicture(program)
                backdrop: stringValue(program, "backdrop")
                artColor: stringValue(program, "artColor")
                live: program.isLive = true
                episode: episodeLine(program, parts)
            })
        end if
    end for
    return shows
end function

' The picture of the show: the one the guide sends, or else the poster kept in the show's own folder.
function showPicture(program as Object) as String
    picture = stringValue(program, "icon")
    if picture <> "" then return CreateObject("roRegex", "^https?://(localhost|127\.0\.0\.1)(:\d+)?(?=/)", "i").Replace(picture, "")
    folder = CreateObject("roRegex", "(/(season|specials|series)\b[^/]*)?/[^/]*$", "i").Replace(stringValue(program, "filePath"), "")
    if folder = "" then return ""
    return "/api/localimage?path=" + (folder + "/poster.jpg").EncodeUriComponent()
end function

' "Show S03E04 — Name" taken apart: { name, episodeName }.
function titleParts(title as String) as Object
    found = CreateObject("roRegex", "^(.+) S\d+E\d+( \S+ (.+))?$", "i").Match(title)
    parts = { name: title, episodeName: "" }
    if found.Count() > 1 then parts.name = found[1]
    if found.Count() > 3 then parts.episodeName = found[3]
    return parts
end function

' "S3 E4 · Name", or "" for what is no episode. Orion's own word for the name comes first, even when it says there is none.
function episodeLine(program as Object, parts as Object) as String
    if stringValue(program, "season") = "" or stringValue(program, "episode") = "" then return ""
    line = "S" + program.season.ToStr() + " E" + program.episode.ToStr()
    name = parts.episodeName
    if program.episodeTitle <> invalid then name = program.episodeTitle
    if name = "" or LCase(name) = LCase(parts.name) then return line
    return line + " · " + name
end function

sub loadPlayback(base as String)
    if m.top.mediaId = "" then
        m.top.error = "This item is missing its Orion media id."
        return
    end if

    levelOption = "0"
    if m.top.volumeLeveling then levelOption = "1"
    playbackUrl = base + "/api/roku/playback/" + urlEscape(m.top.mediaId) + "?volumeLeveling=" + levelOption + choicesAsked()
    if m.top.startAt > 0 then playbackUrl = playbackUrl + "&from=" + m.top.startAt.ToStr()
    playbackUrl = playbackUrl + m.top.party
    ' Orion can wait up to 30 seconds for the first playable segments.
    playback = fetchJsonWithTimeout(withToken(playbackUrl, m.top.token), 35000)
    if playback = invalid then
        ' Some Orion installs expose only the legacy Roku route. That route
        ' authorizes the same profile and waits for HLS before redirecting.
        if m.requestFailure = "Orion returned HTTP 404." then
            legacyUrl = base + "/api/roku/stream/" + urlEscape(m.top.mediaId) + "?quality=720p&volumeLeveling=" + levelOption
            m.top.payload = FormatJson({ mode: "play", url: withToken(legacyUrl, m.top.token) })
            return
        end if
        m.top.error = requestError("Orion could not prepare this video.")
        return
    end if
    ' Older Orion servers return a playable stream without volume leveling.
    if playback.playlistUrl = invalid then
        m.top.error = "Orion did not return an HLS playlist."
        return
    end if
    playlist = playback.playlistUrl
    if playlist = "" then
        m.top.error = "Orion returned an empty HLS playlist URL."
        return
    end if
    if Left(playlist, 1) = "/" then playlist = base + playlist
    playback.mode = "play"
    playback.url = playlist
    if Left(stringValue(playback, "subtitleUrl"), 1) = "/" then playback.subtitleUrl = withToken(base + playback.subtitleUrl, m.top.token)
    m.top.payload = FormatJson(playback)
end sub

' Orion answers the question for news as soon as there is some, or after 25 seconds.
sub askParty(base as String)
    address = withToken(base + "/api/party/" + m.top.report.path, m.top.token)
    if m.top.report.body = invalid then
        answer = fetchJsonWithTimeout(address, 40000)
    else
        answer = postJson(address, m.top.report.body)
    end if
    if answer = invalid then answer = { failed: requestError("Orion did not answer."), busy: m.top.busy }
    m.top.payload = FormatJson(answer)
end sub

' Orion compares an episode with the ones beside it the first time, which takes up to a minute.
sub loadMarkers(base as String)
    marks = fetchJsonWithTimeout(withToken(base + "/api/roku/markers/" + urlEscape(m.top.mediaId), m.top.token), 90000)
    if marks <> invalid then m.top.payload = FormatJson(marks)
end sub

' Everything the movie page shows about one title.
sub loadTitle(base as String)
    data = fetchJson(withToken(base + "/api/roku/title/" + urlEscape(m.top.mediaId) + "?x=1" + choicesAsked(), m.top.token))
    if data = invalid then
        m.top.error = requestError("Could not load this title.")
        return
    end if
    m.top.payload = FormatJson(data)
end sub

' What the viewer asked for and what this TV can show.
function choicesAsked() as String
    asked = "&quality=" + m.top.quality + "&direct=" + m.top.direct
    if m.top.audio <> "" then asked = asked + "&audio=" + m.top.audio
    if m.top.subtitle <> "" then asked = asked + "&subtitle=" + m.top.subtitle
    return asked + tvAbilities()
end function

' What this TV can show, so Orion sends the original picture whenever possible.
function tvAbilities() as String
    device = CreateObject("roDeviceInfo")
    height = Val(device.GetVideoMode())
    level = "4.1"
    if height > 1080 then level = "5.1"
    plays = ["h264"]
    rejected = "," + m.top.cannotPlay + ","
    for each kind in [{ name: "hevc", profile: "main" }, { name: "hevc10", profile: "main 10" }]
        answer = device.CanDecodeVideo({ Codec: "hevc", Profile: kind.profile, Level: level })
        if answer <> invalid and answer.result = true and Instr(1, rejected, "," + kind.name + ",") = 0 then plays.Push(kind.name)
    end for
    display = device.GetDisplayProperties()
    if display <> invalid and display.Hdr10 = true then plays.Push("hdr")
    hears = []
    for each sound in ["ac3", "eac3"]
        answer = device.CanDecodeAudio({ Codec: sound, ChCnt: 6 })
        if answer <> invalid and answer.result = true then hears.Push(sound)
    end for
    return "&height=" + Int(height).ToStr() + "&plays=" + plays.Join(",") + "&hears=" + hears.Join(",")
end function

sub loadProfiles(base as String)
    data = fetchJson(base + "/api/roku/users")
    if data = invalid then
        m.top.error = requestError("Could not load Orion profiles from " + base)
        return
    end if
    if data.users = invalid then
        m.top.error = "Could not load Orion profiles from " + base
        return
    end if
    m.top.payload = FormatJson({ mode: "profiles", users: data.users })
end sub

sub login(base as String)
    name = m.top.userName
    credential = m.top.credential
    if name = "" or credential = "" then
        m.top.error = "Enter the Orion profile PIN or password."
        return
    end if
    result = postJson(base + "/api/auth/login", { name: name, pin: credential })
    if stringValue(result, "token") = "" then
        ' Too many tries: Orion says how long to wait, and asking again by itself would only make it longer.
        if m.answerCode = 429 then m.top.busy = false
        m.top.error = signInRefusal()
        return
    end if
    m.top.payload = FormatJson({ mode: "login", token: result.token })
end sub

' Orion's own words when it gave any: with two-step sign-in it asks for the code this way.
function signInRefusal() as String
    if m.refusal <> "" then return m.refusal
    if isAuthRequestFailure() then return "Orion did not accept that PIN or password."
    return requestError("Orion did not accept that PIN or password.")
end function

sub loadHome(base as String)
    home = buildHome(base, m.top.token)
    if home = invalid then return
    home.mode = "home"
    m.top.payload = FormatJson(home)
end sub

function buildHome(base as String, token as String) as Dynamic
    ' home=1 returns the Home sections, order and visibility set on the server.
    catalog = fetchJson(withToken(base + "/api/roku/catalog?home=1", token))
    if catalog = invalid and isAuthRequestFailure() then
        m.top.error = requestError("Session expired. Choose your Orion profile again.")
        return invalid
    end if
    if catalog = invalid then
        m.top.error = requestError("Could not load the Orion library.")
        return invalid
    end if
    if catalog.home = invalid or catalog.home.rows = invalid then
        m.top.error = "Orion did not return its Home layout. Update the Orion server."
        return invalid
    end if
    ' Live TV is opened from its own menu. Do not let an unresponsive IPTV or
    ' StreamForge source hold the Home screen for another two network timeouts.
    return { user: catalog.user, rows: catalog.home.rows, trailerEnabled: catalog.home.trailerEnabled }
end function

sub loadBrowse(base as String)
    section = m.top.section
    page = m.top.page
    limit = 80
    token = m.top.token
    result = invalid

    if section = "iptv" then
        result = fetchPage(withToken(base + "/api/roku/iptv?page=" + page.ToStr() + "&limit=" + limit.ToStr(), token))
    else if section = "channels" then
        result = fetchStreamForgeChannels(base, token, page, limit)
    else
        result = fetchPage(withToken(base + "/api/roku/browse?section=" + urlEscape(section) + "&page=" + page.ToStr() + "&limit=" + limit.ToStr(), token))
    end if

    if result = invalid then
        m.top.error = requestError("Could not load " + sectionLabel(section) + ".")
        return
    end if
    m.top.payload = FormatJson({
        mode: "browse"
        section: section
        page: page
        limit: limit
        items: pageItems(result)
        total: pageTotal(result)
    })
end sub

' Up to 100 episodes of a show in random order.
sub loadShuffle(base as String)
    data = fetchJson(withToken(base + "/api/shuffle/" + urlEscape(m.top.showName), m.top.token))
    if data = invalid then
        failure = requestError("Could not shuffle this show.")
        if m.answerCode = 404 then failure = "Shuffle needs a newer Orion server"
        m.top.error = failure
        return
    end if
    if pageItems(data).Count() = 0 then
        m.top.error = "This show has no episodes to shuffle."
        return
    end if
    m.top.payload = FormatJson({ mode: "shuffle", items: data.items })
end sub

sub loadEpisodes(base as String)
    showName = m.top.showName
    if showName = "" then
        m.top.error = "This TV show has no name."
        return
    end if
    data = fetchJson(withToken(base + "/api/roku/episodes?showName=" + urlEscape(showName) + "&section=" + urlEscape(m.top.section) + "&season=" + urlEscape(m.top.season), m.top.token))
    if data = invalid then
        m.top.error = requestError("Could not load episodes for " + showName)
        return
    end if
    items = data.items
    if items = invalid then items = []
    heading = stringValue(data, "heading")
    if heading = "" then heading = showName
    m.top.payload = FormatJson({ mode: "episodes", title: showName, heading: heading, listed: data.listed = true, listing: stringValue(data, "listing"), items: items, total: items.Count() })
end sub

function fetchPage(url as String) as Dynamic
    data = fetchJson(url)
    if data = invalid then return invalid
    if data.items = invalid then return { items: [], total: 0 }
    total = data.total
    if total = invalid then total = data.items.Count()
    return { items: data.items, total: total }
end function

function fetchStreamForgeChannels(base as String, token as String, page as Integer, limit as Integer) as Dynamic
    data = fetchJson(withToken(base + "/api/sf/channels?light=1", token))
    if data = invalid then return invalid
    if type(data) <> "roArray" then return invalid
    allItems = []
    for each channel in data
        isActive = channel.active
        if isActive <> false then
            subtitle = channel.group
            if subtitle = invalid then subtitle = "Orion live channel"
            if subtitle = "" then subtitle = "Orion live channel"
            nowProgram = stringValue(channel, "nowTitle")
            guideJson = stringValue(channel, "guideJson")
            if guideJson = "" then guideJson = "[]"
            allItems.Push({
                id: channel.id
                ' Carry the channel and program together in title. Roku keeps
                ' title reliably through task boundaries; the separate custom
                ' guide fields were being discarded by the device runtime.
                title: stringValue(channel, "name") + "||" + guideJson + "||" + stringValue(channel, "logoUrl")
                subtitle: subtitle
                thumbnail: stringValue(channel, "logoUrl")
                kind: "channel"
                section: "channels"
                number: stringValue(channel, "num")
                epgId: stringValue(channel, "epgChannelId")
            })
        end if
    end for
    sortChannelsByNumber(allItems)
    output = []
    start = page * limit
    finish = start + limit - 1
    if finish >= allItems.Count() then finish = allItems.Count() - 1
    if finish >= start then
        for index = start to finish
            output.Push(allItems[index])
        end for
    end if
    return { items: output, total: allItems.Count() }
end function

sub sortChannelsByNumber(items as Object)
    if items = invalid then return
    for i = 0 to items.Count() - 2
        lowest = i
        for j = i + 1 to items.Count() - 1
            if channelNumber(items[j]) < channelNumber(items[lowest]) then lowest = j
        end for
        if lowest <> i then
            temp = items[i]
            items[i] = items[lowest]
            items[lowest] = temp
        end if
    end for
end sub

function channelNumber(channel as Object) as Integer
    value = stringValue(channel, "number")
    if value = "" then return 999999
    return value.ToInt()
end function

' A page may take this long while Orion is busy; the please-wait screen is up meanwhile.
function pageWait() as Integer
    return 30000
end function

function fetchJson(url as String) as Dynamic
    return fetchJsonWithTimeout(url, pageWait())
end function

function fetchJsonWithTimeout(url as String, timeoutMs as Integer) as Dynamic
    return fetchTogether([{ url: url, patience: timeoutMs }])[0]
end function

' Several addresses at once: { url, patience } each, answers in the same order, invalid for those that failed.
' The reason kept is the one for the first address, the page itself.
function fetchTogether(requests as Object) as Object
    port = CreateObject("roMessagePort")
    clock = CreateObject("roTimespan")
    clock.Mark()
    answers = []
    waiting = {}
    for index = 0 to requests.Count() - 1
        answers.Push(invalid)
        if requests[index].url <> "" then
            transfer = newTransfer(requests[index].url, port)
            transfer.AsyncGetToString()
            waiting[transfer.GetIdentity().ToStr()] = { index: index, transfer: transfer, until: requests[index].patience }
        end if
    end for
    while waiting.Count() > 0
        soonest = pageWait() * 2
        for each id in waiting
            if waiting[id].until < soonest then soonest = waiting[id].until
        end for
        remaining = soonest - clock.TotalMilliseconds()
        event = invalid
        if remaining > 0 then event = wait(remaining, port)
        if type(event) = "roUrlEvent" then
            id = event.GetSourceIdentity().ToStr()
            if waiting.DoesExist(id) then
                index = waiting[id].index
                answers[index] = readAnswer(event, index = 0)
                waiting.Delete(id)
            end if
        else
            for each id in waiting.Keys()
                if waiting[id].until <= clock.TotalMilliseconds() then
                    waiting[id].transfer.AsyncCancel()
                    if waiting[id].index = 0 then noAnswer(waiting[id].until)
                    waiting.Delete(id)
                end if
            end for
        end if
    end while
    return answers
end function

' Whether this TV may play now, and for how long. An Orion without watch times says nothing.
sub loadWatchTime(base as String)
    state = fetchJson(withToken(base + "/api/watch-time", m.top.token))
    if state <> invalid then m.top.payload = FormatJson(state)
end sub

' Which TV this is, so that watch times can be set for it. The id belongs to this app on this Roku only.
sub introduceTv(transfer as Object)
    if m.device = invalid then
        info = CreateObject("roDeviceInfo")
        m.device = { id: info.GetChannelClientId(), name: info.GetFriendlyName() }
    end if
    transfer.AddHeader("X-Orion-Device", m.device.id)
    transfer.AddHeader("X-Orion-Device-Name", m.device.name)
end sub

function newTransfer(url as String, port as Object) as Object
    transfer = CreateObject("roUrlTransfer")
    transfer.SetMessagePort(port)
    transfer.SetUrl(url)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.AddHeader("Accept", "application/json")
    ' Pages arrive compressed, about a fifth of the size.
    transfer.EnableEncodings(true)
    ' Orion says in the answer why it refused.
    transfer.RetainBodyOnError(true)
    introduceTv(transfer)
    if m.top.token <> "" then transfer.AddHeader("Authorization", "Bearer " + m.top.token)
    return transfer
end function

sub noAnswer(waited as Integer)
    m.requestFailure = "The Roku could not reach Orion within " + Int(waited / 1000).ToStr() + " seconds."
    m.top.busy = true
end sub

function readAnswer(event as Object, matters as Boolean) as Dynamic
    code = event.GetResponseCode()
    if matters then m.answerCode = code
    if code = 200 then
        data = ParseJson(event.GetString())
        if data = invalid and matters then m.requestFailure = "Orion returned an empty response."
        return data
    end if
    if not matters then return invalid
    m.requestFailure = "Orion returned HTTP " + code.ToStr() + "."
    if code < 0 then m.requestFailure = "The Roku could not connect to Orion."
    refusal = ParseJson(event.GetString())
    if type(refusal) = "roAssociativeArray" and refusal.error <> invalid then
        m.refusal = stringValue(refusal, "error")
        if code = 423 or refusal.code = "PARTY" then m.requestFailure = refusal.error
        if code = 423 then
            m.top.watchScreen = { title: "Watch time", text: refusal.error }
            if refusal.screen <> invalid then m.top.watchScreen = refusal.screen
        end if
    end if
    m.top.busy = code < 0 or code >= 500 or code = 429
    m.top.unreachable = code < 0
    return invalid
end function

function requestError(fallback as String) as String
    if m.requestFailure = invalid then return fallback
    if m.requestFailure <> "" then return m.requestFailure
    return fallback
end function

function isAuthRequestFailure() as Boolean
    if m.requestFailure = invalid then return false
    return Instr(1, m.requestFailure, "HTTP 401") > 0 or Instr(1, m.requestFailure, "HTTP 403") > 0
end function

function postJson(url as String, payload as Object) as Dynamic
    return postJsonWithTimeout(url, payload, pageWait())
end function

function postJsonWithTimeout(url as String, payload as Object, timeoutMs as Integer) as Dynamic
    port = CreateObject("roMessagePort")
    transfer = newTransfer(url, port)
    transfer.AddHeader("Content-Type", "application/json")
    if not transfer.AsyncPostFromString(FormatJson(payload)) then
        m.requestFailure = "The Roku could not start the Orion request."
        return invalid
    end if
    event = wait(timeoutMs, port)
    if type(event) <> "roUrlEvent" then
        transfer.AsyncCancel()
        noAnswer(timeoutMs)
        return invalid
    end if
    return readAnswer(event, true)
end function

function pageItems(page as Dynamic) as Object
    if page = invalid then return []
    if page.items = invalid then return []
    return page.items
end function

function pageTotal(page as Dynamic) as Integer
    if page = invalid then return 0
    if page.total = invalid then return 0
    return page.total
end function

function stringValue(item as Dynamic, key as String) as String
    if item = invalid then return ""
    value = item[key]
    if value = invalid then return ""
    return value.ToStr()
end function

function joinValues(values as Object, separator as String) as String
    output = ""
    for each value in values
        if output <> "" then output = output + separator
        output = output + value.ToStr()
    end for
    return output
end function

function withToken(url as String, token as String) as String
    if token = "" then return url
    separator = "?"
    if Instr(1, url, "?") > 0 then separator = "&"
    return url + separator + "token=" + token
end function

function normalizeServer(value as String) as String
    server = value.Trim()
    if server = "" then return ""
    scheme = LCase(Left(server, 8))
    if Left(scheme, 7) <> "http://" and scheme <> "https://" then
        if Instr(1, server, "://") > 0 then return ""
        server = "http://" + server
    end if
    while Len(server) > 0 and Right(server, 1) = "/"
        server = Left(server, Len(server) - 1)
    end while
    return server
end function

function urlEscape(value as String) as String
    transfer = CreateObject("roUrlTransfer")
    return transfer.Escape(value)
end function

function urlParameter(url as String, key as String) as String
    marker = key + "="
    position = Instr(1, url, marker)
    if position <= 0 then return ""
    value = Mid(url, position + Len(marker))
    ampersand = Instr(1, value, "&")
    if ampersand > 0 then value = Left(value, ampersand - 1)
    transfer = CreateObject("roUrlTransfer")
    return transfer.Unescape(value)
end function

function sectionLabel(section as String) as String
    if section = "tvShows" then return "TV Shows"
    if section = "musicVideos" then return "Music Videos"
    if section = "iptv" then return "Live TV"
    if section = "channels" then return "Orion Channels"
    if section = "themes" then return "Themes"
    if section = "collections" then return "Collections"
    if Left(section, 12) = "collections:" then return "Collections"
    if Left(section, 9) = "networks:" then return "Networks"
    if Left(section, 8) = "network:" then return "Network"
    if Left(section, 7) = "genres:" then return "Categories"
    if Left(section, 6) = "genre:" then return "Category"
    if Left(section, 11) = "collection:" then return "Collection"
    if Left(section, 7) = "custom:" then return "Library"
    return section
end function

sub checkServer(base as String)
    data = fetchJson(base + "/api/roku/users")
    if type(data) <> "roAssociativeArray" then
        m.top.error = requestError("This address did not return an Orion server response.")
        return
    end if
    if type(data.users) <> "roArray" then
        m.top.error = "This address is reachable, but did not return an Orion user list."
        return
    end if
    m.top.payload = FormatJson({mode: "checkServer", ok: true})
end sub
