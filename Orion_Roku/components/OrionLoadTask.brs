sub init()
    m.top.functionName = "loadTask"
end sub

sub loadTask()
    m.requestFailure = ""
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
    else
        loadHome(base)
    end if
end sub

sub loadHub(base as String)
    mediaType = m.top.section
    token = m.top.token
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

    ' Opening a library needs only its first page. Loading thousands of tracks
    ' and sending them across the task/render-thread boundary blocked navigation.
    media = fetchPage(withToken(base + "/api/roku/browse?section=" + urlEscape(mediaType) + "&page=0&limit=100", token))
    if media = invalid then
        m.top.error = "Could not load " + sectionLabel(mediaType) + "."
        return
    end if

    categories = { items: [], total: 0 }
    if categorySection <> "" then
        categoryResult = fetchOptionalHubPage(withToken(base + "/api/roku/browse?section=" + urlEscape(categorySection) + "&page=0&limit=40", token))
        if categoryResult <> invalid then categories = categoryResult
    end if

    collections = { items: [], total: 0 }
    if collectionSection <> "" then
        collectionResult = fetchOptionalHubPage(withToken(base + "/api/roku/browse?section=" + urlEscape(collectionSection) + "&page=0&limit=40", token))
        if collectionResult <> invalid then collections = collectionResult
    end if

    networks = { items: [], total: 0 }
    if networkSection <> "" then
        networkResult = fetchOptionalHubPage(withToken(base + "/api/roku/browse?section=" + urlEscape(networkSection) + "&page=0&limit=40", token))
        if networkResult <> invalid then networks = networkResult
    end if

    m.top.payload = FormatJson({
        mode: "hub"
        section: mediaType
        mediaType: mediaType
        categorySection: categorySection
        items: pageItems(media)
        total: pageTotal(media)
        nextPage: 1
        collections: pageItems(collections)
        networks: pageItems(networks)
        categories: pageItems(categories)
    })
end sub

function fetchOptionalHubPage(url as String) as Dynamic
    ' Categories should not hold a library switch for the standard 10-second
    ' network timeout each when the server or a share is slow.
    data = fetchJsonWithTimeout(url, 4000)
    if data = invalid then return invalid
    if data.items = invalid then return invalid
    return { items: data.items, total: pageTotal(data) }
end function

sub loadGridPage(base as String)
    section = m.top.section
    page = m.top.page
    data = fetchJson(withToken(base + "/api/roku/browse?section=" + urlEscape(section) + "&page=" + page.ToStr() + "&limit=100", m.top.token))
    if data = invalid then
        m.top.error = "Could not load " + sectionLabel(section) + "."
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
        endpoint = "/api/tv-trailers/" + urlEscape(showName)
    end if
    data = fetchJsonWithTimeout(withToken(base + endpoint, m.top.token), 5000)
    url = ""
    if data <> invalid and data.trailers <> invalid then
        for each trailer in data.trailers
            url = stringValue(trailer, "url")
            if url <> "" then exit for
        end for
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
    m.top.payload = FormatJson({ mode: "play", url: playlist, live: true })
end sub

sub loadGuide(base as String)
    channels = fetchStreamForgeChannels(base, m.top.token, 0, 72)
    if channels = invalid then
        m.top.error = requestError("Could not load Live TV channels.")
        return
    end if
    items = pageItems(channels)
    output = []
    currentProgrammeRecords = 0
    for index = 0 to items.Count() - 1
        channel = items[index]
        ' subtitle is a standard Roku content field. Keep the programme there
        ' through the entire task payload instead of relying on a custom field.
        packedTitle = stringValue(channel, "title")
        parts = packedTitle.Split("||")
        channelName = packedTitle
        guideJson = "[]"
        logoUrl = ""
        nextTitle = ""
        if parts.Count() > 0 then channelName = parts[0]
        if parts.Count() > 1 then guideJson = parts[1]
        if parts.Count() > 2 then logoUrl = parts[2]
        guide = ParseJson(guideJson)
        if guide <> invalid and guide.Count() > 0 then currentProgrammeRecords = currentProgrammeRecords + 1
        output.Push({
            id: stringValue(channel, "id")
            title: channelName + "||" + guideJson + "||" + logoUrl
            number: stringValue(channel, "number")
        })
    end for
    guideDetails = currentProgrammeRecords.ToStr() + " current programmes"
    m.top.payload = FormatJson({ mode: "guide", channels: output, total: pageTotal(channels), guideDetails: guideDetails, nowById: playingNow(base) })
end sub

' What every channel is showing right now, with its picture and description, for the panel above the guide.
function playingNow(base as String) as Object
    byId = {}
    clock = CreateObject("roDateTime")
    stamp = clock.AsSeconds()
    url = base + "/api/sf/schedule?from=" + stamp.ToStr() + "000&to=" + (stamp + 60).ToStr() + "000"
    schedule = fetchJson(withToken(url, m.top.token))
    if type(schedule) <> "roArray" then return byId
    for each entry in schedule
        if entry.channel <> invalid and entry.programs <> invalid and entry.programs.Count() > 0 then
            program = entry.programs[0]
            startAt = 0
            endAt = 0
            if program.start <> invalid then startAt = Int(program.start / 1000)
            if program["end"] <> invalid then endAt = Int(program["end"] / 1000)
            byId[stringValue(entry.channel, "id")] = {
                title: stringValue(program, "title")
                desc: Left(stringValue(program, "desc"), 320)
                icon: stringValue(program, "icon")
                season: stringValue(program, "season")
                episode: stringValue(program, "episode")
                start: startAt
                finish: endAt
            }
        end if
    end for
    return byId
end function

sub loadPlayback(base as String)
    if m.top.mediaId = "" then
        m.top.error = "This item is missing its Orion media id."
        return
    end if

    levelOption = "0"
    if m.top.volumeLeveling then levelOption = "1"
    playbackUrl = base + "/api/roku/playback/" + urlEscape(m.top.mediaId) + "?quality=720p&volumeLeveling=" + levelOption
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
    m.top.payload = FormatJson({ mode: "play", url: playlist })
end sub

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
    if result = invalid then
        m.top.error = requestError("Orion did not accept that PIN or password.")
        return
    end if
    if result.token = invalid then
        m.top.error = requestError("Orion did not accept that PIN or password.")
        return
    end if
    if result.token = "" then
        m.top.error = requestError("Orion did not accept that PIN or password.")
        return
    end if
    home = buildHome(base, result.token)
    if home = invalid then
        m.top.error = requestError("Orion signed in, but the Roku could not load your library.")
        return
    end if
    home.mode = "loginHome"
    home.token = result.token
    m.top.payload = FormatJson(home)
end sub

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
        m.top.error = "Could not load " + sectionLabel(section) + "."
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

sub loadEpisodes(base as String)
    showName = m.top.showName
    if showName = "" then
        m.top.error = "This TV show has no name."
        return
    end if
    data = fetchJson(withToken(base + "/api/roku/episodes?showName=" + urlEscape(showName), m.top.token))
    if data = invalid then
        m.top.error = "Could not load episodes for " + showName
        return
    end if
    items = data.items
    if items = invalid then items = []
    m.top.payload = FormatJson({ mode: "episodes", title: showName, items: items, total: items.Count() })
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

function fetchJson(url as String) as Dynamic
    return fetchJsonWithTimeout(url, 10000)
end function

function fetchJsonWithTimeout(url as String, timeoutMs as Integer) as Dynamic
    transfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    transfer.SetMessagePort(port)
    transfer.SetUrl(url)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.AddHeader("Accept", "application/json")
    if m.top.token <> "" then transfer.AddHeader("Authorization", "Bearer " + m.top.token)
    transfer.AsyncGetToString()
    event = wait(timeoutMs, port)
    if event = invalid then
        transfer.AsyncCancel()
        m.requestFailure = "The Roku could not reach Orion within " + StrI(timeoutMs / 1000).Trim() + " seconds."
        return invalid
    end if
    if type(event) <> "roUrlEvent" then
        transfer.AsyncCancel()
        m.requestFailure = "The Roku received an unexpected network response."
        return invalid
    end if
    code = event.GetResponseCode()
    if code <> 200 then
        m.requestFailure = "Orion returned HTTP " + code.ToStr() + "."
        return invalid
    end if
    body = event.GetString()
    if body = invalid then
        m.requestFailure = "Orion returned an empty response."
        return invalid
    end if
    if body = "" then
        m.requestFailure = "Orion returned an empty response."
        return invalid
    end if
    return ParseJson(body)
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
    return postJsonWithTimeout(url, payload, 10000)
end function

function postJsonWithTimeout(url as String, payload as Object, timeoutMs as Integer) as Dynamic
    transfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    transfer.SetMessagePort(port)
    transfer.SetUrl(url)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.AddHeader("Accept", "application/json")
    transfer.AddHeader("Content-Type", "application/json")
    ' Channel startup is a POST and therefore requires the same saved bearer
    ' token as the catalog. Without this, every attempt returned 401 and the
    ' app reopened the profile password dialog.
    if m.top.token <> "" then transfer.AddHeader("Authorization", "Bearer " + m.top.token)
    if not transfer.AsyncPostFromString(FormatJson(payload)) then
        m.requestFailure = "The Roku could not start the Orion request."
        return invalid
    end if
    event = wait(timeoutMs, port)
    if event = invalid then
        transfer.AsyncCancel()
        m.requestFailure = "The Orion request timed out after " + StrI(timeoutMs / 1000).Trim() + " seconds."
        return invalid
    end if
    if type(event) <> "roUrlEvent" then
        transfer.AsyncCancel()
        m.requestFailure = "The Roku received an unexpected Orion response."
        return invalid
    end if
    code = event.GetResponseCode()
    if code <> 200 then
        m.requestFailure = "Orion returned HTTP " + code.ToStr() + "."
        return invalid
    end if
    body = event.GetString()
    if body = invalid then
        m.requestFailure = "Orion returned an empty response."
        return invalid
    end if
    if body = "" then
        m.requestFailure = "Orion returned an empty response."
        return invalid
    end if
    return ParseJson(body)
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
