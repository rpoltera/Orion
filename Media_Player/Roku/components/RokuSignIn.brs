sub requestSignInEmail(userName as String)
    if m.emailRequestPending = true then return
    beginLaunchDialog()
    m.pendingUserName = userName
    m.signInEmail = ""
    m.emailRequestPending = true
    m.signInStore = CreateObject("roSGNode", "ChannelStore")
    m.signInStore.requestedUserData = "email"
    info = CreateObject("roSGNode", "ContentNode")
    info.addFields({ context: "signin" })
    m.signInStore.requestedUserDataInfo = info
    ' A sentinel makes a Cancel result (invalid) a field change too.
    m.signInStore.userData = CreateObject("roSGNode", "ContentNode")
    m.signInStore.observeField("userData", "onSignInUserData")
    m.signInStore.command = "getUserData"
end sub

sub onSignInUserData(event as Object)
    if m.emailRequestPending <> true or m.signInStore = invalid then return
    if not m.signInStore.isSameNode(event.getRoSGNode()) then return
    data = event.getData()
    email = ""
    if data <> invalid then email = stringValue(data, "email")
    m.signInStore.unobserveField("userData")
    m.signInStore = invalid
    showSignInEmailDialog(email)
end sub

sub showSignInEmailDialog(email as String)
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.keyboardDomain = "email"
    dialog.title = "Confirm email for " + m.pendingUserName
    dialog.text = email
    dialog.buttons = ["Continue", "Cancel"]
    dialog.observeField("buttonSelected", "onSignInEmailConfirmed")
    m.emailDialog = dialog
    m.top.dialog = dialog
end sub

sub onSignInEmailConfirmed(event as Object)
    if m.emailDialog = invalid then return
    if not m.emailDialog.isSameNode(event.getRoSGNode()) then return
    email = m.emailDialog.text.Trim()
    if event.getData() = 0 then
        if not CreateObject("roRegex", "^[^ @]+@[^ @]+\.[^ @]+$", "").IsMatch(email) then
            m.emailDialog.title = "Enter a valid email address"
            return
        end if
    end if
    m.emailDialog.unobserveField("buttonSelected")
    m.emailDialog = invalid
    m.top.dialog = invalid
    m.emailRequestPending = false
    if event.getData() = 0 then
        m.signInEmail = email
        showPinDialog(m.pendingUserName)
    else
        m.signInEmail = ""
        focusLibraryShelf()
    end if
end sub

sub saveSignInEmail()
    if m.signInEmail = invalid or m.signInEmail = "" then return
    ' Associate email with this successful local profile login only.
    ' The profile PIN/password remains the server authentication credential.
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Write("accountEmail", m.signInEmail)
    registry.Write("accountEmailProfile", m.pendingUserName)
    registry.Flush()
end sub
