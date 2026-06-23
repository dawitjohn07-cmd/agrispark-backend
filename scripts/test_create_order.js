require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

(async () => {
    try {
        const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

        const { data: auth, error: authError } = await supabase.auth.signInWithPassword({
            email: 'dawityohansgebre@gmail.com',
            password: 'AgriSpark123!',
        });

        if (authError) {
            console.error('Auth error:', authError);
            process.exit(1);
        }

        const token = auth.session?.access_token;
        if (!token) {
            console.error('No access token returned from Supabase sign-in');
            process.exit(1);
        }

        const res = await fetch('http://localhost:5000/api/orders', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer ' + token,
            },
            body: JSON.stringify({
                product_id: 'a1770f04-b99b-4a51-91b6-2e28daf47ab2',
                quantity: 1,
                payment_method: 'Bank Transfer',
                transaction_reference: 'BT-TEST-20260527',
            }),
        });

        const text = await res.text();
        console.log('STATUS=' + res.status);
        console.log(text);
        process.exit(0);
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
})();
