' Somebody on this Orion invites whoever watches here: it pops up over any page and over a video.
' OK takes the chosen button, Back is "Not now". Each invitation shows up once.

sub initInvitations()
    m.invitePopup = m.top.findNode("invitePopup")
    m.invitation = invalid
    m.inviteAsked = invalid
    m.inviteJoins = true
    m.seenInvitations = {}
    m.inviteTick = m.top.findNode("inviteTick")
    m.inviteTick.observeField("fire", "lookForInvitations")
    m.inviteTick.control = "start"
end sub

' Nothing else may be waiting for the remote.
function mayBeInvited() as Boolean
    if m.token = invalid or m.token = "" or normalizeServer(m.top.serverUrl) = "" then return false
    if m.startupActive = true or inParty() or m.loader <> invalid then return false
    return m.invitation = invalid and m.top.dialog = invalid and not m.settingsPage.visible and not m.waitGroup.visible and not m.watchScreen.visible
end function

sub lookForInvitations()
    if m.inviteAsked <> invalid or not mayBeInvited() then return
    m.inviteAsked = askParty("invitations", invalid, "onInvitations")
end sub

sub onInvitations(event as Object)
    if m.inviteAsked = invalid or not m.inviteAsked.isSameNode(event.getRoSGNode()) then return
    m.inviteAsked = invalid
    answer = ParseJson(event.getData())
    ' An older Orion knows no invitations.
    if answer = invalid or answer.invitations = invalid or not mayBeInvited() then return
    for each invitation in answer.invitations
        if not m.seenInvitations.DoesExist(invitation.code) then
            showInvitation(invitation)
            return
        end if
    end for
end sub

sub showInvitation(invitation as Object)
    m.seenInvitations[invitation.code] = true
    m.invitation = invitation
    from = stringValue(invitation, "host")
    if from = "" then from = "Somebody"
    title = stringValue(invitation, "title")
    if stringValue(invitation, "show") <> "" then title = invitation.show + " · " + title
    m.top.findNode("inviteFrom").text = from + " invites you to watch"
    m.top.findNode("inviteTitle").text = title
    chooseInviteButton(true)
    m.invitePopup.visible = true
    m.invitePopup.setFocus(true)
end sub

sub chooseInviteButton(joins as Boolean)
    m.inviteJoins = joins
    colors = ["0xFFFFFFFF", "0x0A0C12FF"]
    if joins then colors = ["0x0A0C12FF", "0xFFFFFFFF"]
    m.top.findNode("inviteJoin").color = colors[0]
    m.top.findNode("inviteNo").color = colors[1]
    place = m.top.findNode("inviteNo").translation
    if joins then place = m.top.findNode("inviteJoin").translation
    m.top.findNode("invitePill").translation = place
end sub

function inviteKey(key as String) as Boolean
    if m.invitation = invalid then return false
    if key = "left" or key = "right" then
        chooseInviteButton(key = "left")
    else if key = "back" then
        answerInvitation(false)
    else if LCase(key) = "ok" then
        answerInvitation(m.inviteJoins)
    end if
    return true
end function

sub answerInvitation(joins as Boolean)
    code = m.invitation.code
    m.invitation = invalid
    m.invitePopup.visible = false
    if m.video.visible and not m.musicActive then
        m.video.setFocus(true)
    else if m.musicActive then
        m.top.setFocus(true)
    else if m.navActive then
        showNavigationMenu()
    else
        focusCurrentView()
    end if
    if joins then
        m.partyAside = askParty(code + "/join", {}, "onPartyEntered")
    else
        m.partyAside = askParty(code + "/no", {}, "")
    end if
end sub
