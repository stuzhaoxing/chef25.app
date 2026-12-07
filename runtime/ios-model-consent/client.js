(() => {
    'use strict';
    const prefix = '/api/tavtale/model-consent';
    const zh = navigator.language.toLowerCase().startsWith('zh');
    const t = (chinese, english) => zh ? chinese : english;
    let state = { grants: [], pending: [] };
    let managing = false;
    let busy = false;
    let failure = '';
    let lastKey = '';
    const dialog = document.createElement('dialog');
    dialog.id = 'tavtale-model-dialog';
    dialog.setAttribute('aria-labelledby', 'tavtale-model-title');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const nativeModal = typeof dialog.showModal === 'function';
    const backdrop = document.createElement('div');
    backdrop.id = 'tavtale-model-backdrop';
    backdrop.hidden = true;
    document.body.append(backdrop, dialog);
    let returnFocus = null;
    function setOpen(open) {
        if (dialog.hasAttribute('open') === open) return;
        if (open) returnFocus = document.activeElement;
        if (nativeModal) {
            if (open) dialog.showModal();
            else dialog.close();
        } else {
            backdrop.hidden = !open;
            dialog.toggleAttribute('open', open);
            if (open) dialog.querySelector('button')?.focus();
            else returnFocus?.focus();
        }
    }
    dialog.addEventListener('keydown', event => {
        if (nativeModal) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
        }
        if (event.key === 'Tab') {
            const buttons = [...dialog.querySelectorAll('button:enabled')];
            const first = buttons[0], last = buttons[buttons.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault(); last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault(); first.focus();
            }
        }
    });

    function element(tag, text) {
        const node = document.createElement(tag);
        node.textContent = text;
        return node;
    }
    function button(text, action, primary = false) {
        const node = element('button', text);
        node.type = 'button';
        node.className = primary ? 'tt-primary' : '';
        node.disabled = busy;
        node.onclick = action;
        return node;
    }
    function closeManager() {
        managing = false;
        failure = '';
        render();
    }
    async function change(path, body) {
        if (busy) return;
        busy = true;
        failure = '';
        render();
        try {
            const csrf = await fetch('/csrf-token', { cache: 'no-store' });
            if (!csrf.ok) throw new Error();
            const { token } = await csrf.json();
            const result = await fetch(prefix + path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
                body: JSON.stringify(body),
            });
            if (!result.ok && result.status !== 409) throw new Error();
        } catch {
            failure = t('操作未完成，请重试。', 'The change could not be saved. Please retry.');
        } finally {
            busy = false;
            render();
        }
    }
    function render() {
        const key = JSON.stringify([state, managing, busy, failure]);
        if (key === lastKey) return;
        lastKey = key;
        const pending = state.pending[0];
        if (!pending && !managing) {
            setOpen(false);
            return;
        }
        const title = element('h2', pending
            ? t('允许连接这个模型服务吗？', 'Allow this model service?')
            : t('模型服务授权', 'Model service permissions'));
        title.id = 'tavtale-model-title';
        dialog.replaceChildren(title);
        if (pending) {
            dialog.append(element('code', pending.origin), element('p', t(
                '连接时可能向此接收方发送已配置的认证信息。生成回复时，还会发送你的消息、所选角色和相关聊天上下文，可能包括附件。服务提供方按其隐私政策处理这些数据。',
                'Connecting can send your configured credentials to this recipient. Generating a reply also sends your message, character details, and relevant chat history, which may include attachments. The provider handles this data under its privacy policy.',
            )), element('p', t(
                '授权在本次 App 运行期间有效。你可以在设置的「模型服务授权」中撤销。',
                'Permission lasts for this app session. Revoke it in Settings under Model service permissions.',
            )));
            const actions = document.createElement('div');
            actions.className = 'tt-actions';
            actions.append(
                button(t('拒绝', 'Decline'), () => change('/decision', { id: pending.id, allow: false })),
                button(t('允许连接', 'Allow'), () => change('/decision', { id: pending.id, allow: true }), true),
            );
            dialog.append(actions);
        } else {
            dialog.append(element('p', state.grants.length
                ? t('撤销后，下次发送前会再次询问。', 'After revocation, sending to this service requires permission again.')
                : t('本次运行尚未授权任何模型服务。', 'No model services are authorized in this session.')));
            for (const origin of state.grants) {
                const row = document.createElement('div');
                row.className = 'tt-recipient';
                row.append(element('code', origin), button(t('撤销', 'Revoke'), () => change('/revoke', { origin })));
                dialog.append(row);
            }
            dialog.append(button(t('完成', 'Done'), closeManager, true));
        }
        if (failure) dialog.append(element('p', failure));
        setOpen(true);
    }
    dialog.oncancel = event => {
        event.preventDefault();
        if (state.pending[0]) {
            change('/decision', { id: state.pending[0].id, allow: false });
        } else {
            closeManager();
        }
    };
    const events = new EventSource(prefix + '/events');
    events.onmessage = event => {
        state = JSON.parse(event.data);
        failure = '';
        render();
    };
    window.addEventListener('tavtale-model-permissions', () => {
        managing = true;
        render();
    });
    document.documentElement.dataset.tavtaleModelPermissions = 'ready';
})();
