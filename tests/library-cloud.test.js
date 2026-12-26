"use strict";
const assert = require("node:assert/strict");
const {test} = require("node:test");
const release = require("./release-path.cjs");
const Cloud = require(release("library-cloud.js"));
const Store = require(release("library-store.js"));
const S = require(release("library-sync.js"));
const modules = {hub:require(release("library-core.js")),books:require(release("library-books.js")),
    reader:require(release("library-reader.js")),explore:require(release("library-explore.js"))};
const owner = {origin:"https://qa.example.invalid",userId:"reader"};
const title = "舊書房";
const copy = (id,amount=8900) => ({id,title,region:"TW",edition:"普通版",format:"paper",volume:1,cents:amount,purchasedOn:"2026-01-01"});
const packet = (copies,base) => S.project({copies,bookmarks:[],ranges:[]},base);
const apply = async (db,copies)=>db.save("books",{...db.state("books"),copies});
const noop=()=>{};
async function fixture() {
    const vault = {
        async get(key) { assert.equal(key,Store.KEY); return structuredClone(this.stored); },
        async getMany(keys) {
            assert.deepEqual(keys,[Store.KEY,Store.CLOUD]);
            return structuredClone([this.stored,this.cloud]);
        },
        async updateMany(keys,transform) {
            const result = transform(...await this.getMany(keys));
            if (this.quota) throw new DOMException("quota","QuotaExceededError");
            [this.stored,this.cloud] = structuredClone(result);
            return result;
        },
        async update(key,transform) {
            const value = transform(await this.get(key));
            if (this.quota) throw new DOMException("quota","QuotaExceededError");
            this.stored = structuredClone(value);
            return value;
        }
    };
    const db = Store.create(vault,modules);
    await db.load();
    const state = {reads:0,writes:[],row:null,db,vault,verify:noop,consent:()=>true,choose:()=>null,guard:noop};
    const client = {
        from(table) {
            assert.equal(table,"anime_tracker_library");
            return {select:()=>({eq:(key,id)=>{
                assert.deepEqual([key,id],["user_id",owner.userId]);
                return {abortSignal:()=>({maybeSingle:async()=>{
                    state.reads++;
                    return {data:structuredClone(state.row)};
                }})};
            }})};
        },
        rpc(name,args) {
            assert.equal(name,"anime_tracker_library_compare_and_save");
            return {abortSignal:async()=>{
                assert.equal(args.expected_user_id,owner.userId);
                state.writes.push(args);
                await state.onSend?.(args);
                if (args.expected_revision!==(state.row?.revision || 0)) return {data:{status:"conflict"}};
                state.row={user_id:owner.userId,revision:args.expected_revision+1,payload:args.incoming_payload,last_mutation_id:args.mutation_id};
                await state.afterWrite?.(args);
                return {data:{status:"saved",revision:state.row.revision}};
            }};
        }
    };
    state.run=(opts={})=>Cloud.synchronize({db,client,owner,verify:state.verify,guard:state.guard,consent:state.consent,choose:state.choose,...opts});
    state.display=async()=>Cloud.inspect(await db.cloudSnapshot());
    state.save=copies=>apply(db,copies);
    state.rows=()=>db.state("books").copies;
    return state;
}

test("An inactive main account cannot opt in or auto-read a shelf. New empty profiles never publish emptiness",async()=>{
    const x=await fixture();
    assert.equal(await x.run({automatic:true}),"disabled");
    await assert.rejects(x.run({binding:{...owner,userId:"someone-else"}}),/其他帳號/);
    assert.equal(x.reads,0);
    assert.equal(x.vault.stored,undefined);
    assert.equal(await x.run(),"current");
    assert.equal(x.row,null);
    assert.equal(x.writes.length,0);
    assert.equal((await x.display()).enabled,true);
    await x.save([copy("first")]);
    await x.run({automatic:true});
    assert.equal(x.row.revision,1);
    await assert.rejects(x.run({owner:{...owner,origin:"https://other.example.invalid"}}),/其他帳號/);
    assert.equal(x.reads,2);
});

test("A competing remote revision is merged without confusing a remote addition with a missing local book",async()=>{
    const x=await fixture();
    await x.save([copy("z"),copy("a")]);
    x.onSend=async()=>{
        x.onSend=undefined;
        x.row={user_id:owner.userId,revision:1,payload:packet([copy("external")]),last_mutation_id:"other"};
    };
    assert.equal(await x.run(),"merged");
    assert.deepEqual(x.writes.map(r=>r.expected_revision),[0,1]);
    assert.deepEqual(x.rows().map(row=>row.id),["z","a","external"]);
    assert.equal(x.row.payload.copies.length,3);
    assert.equal((await x.display()).dirty,false);
    const rev=x.db.revision;
    await x.run({automatic:true});
    assert.equal(x.db.revision,rev);
    assert.equal(x.writes.length,2);
});

test("An edit while a write is in flight survives; a remote addition is applied once after recovery",async()=>{
    const x=await fixture();
    await x.save([copy("mine")]);
    x.row={user_id:owner.userId,revision:1,payload:packet([copy("new")]),last_mutation_id:"external"};
    x.afterWrite=async()=>{ x.afterWrite=undefined; await x.save([copy("mine",2800)]); };
    await assert.rejects(x.run(),/其他操作/);
    assert.equal(x.rows()[0].cents,2800);
    assert.equal((await x.display()).dirty,true);
    const reopened=Store.create(x.vault,modules);
    await reopened.load();
    assert.equal(await x.run({db:reopened,automatic:true}),"merged");
    assert.deepEqual(reopened.state("books").copies.map(row=>[row.id,row.cents]),[["mine",2800],["new",8900]]);
    assert.deepEqual(x.row.payload.deleted.copies,[]);
    assert.equal(x.row.revision,3);
});

test("No checkpoint on quota failure before upload. A later failure after upload cannot duplicate the transaction",async()=>{
    const x=await fixture();
    await x.save([copy("a")]);
    const before=x.db.backup().data;
    x.vault.quota=true;
    await assert.rejects(x.run(),{name:"QuotaExceededError"});
    assert.equal(x.writes.length,0);
    assert.equal(x.vault.cloud,undefined);
    x.vault.quota=false;
    x.afterWrite=()=>{x.vault.quota=true;};
    await assert.rejects(x.run(),{name:"QuotaExceededError"});
    assert.equal(x.vault.cloud.checkedAt,null);
    assert.equal((await x.display()).dirty,true);
    assert.deepEqual(x.db.backup().data,before);
    x.vault.quota=false;
    assert.equal(await x.run({automatic:true}),"current");
    assert.equal(x.writes.length,1);
    assert.equal(x.vault.cloud.pending,null);
});

test("Restores, undo and old backups stay local until compared. The checkpoint never appears in an export",async()=>{
    const x=await fixture();
    await x.save([copy("a")]);
    const older=x.db.backup();
    await x.db.save("hub",{...x.db.state("hub"),saved:[{id:"11",kitsu:"10",title:"仍在本機",added:"2026-10-22"}]});
    await x.save([copy("a"),copy("b")]);
    await x.run();
    const saved=x.db.backup();
    assert.equal(JSON.stringify(saved).includes(owner.origin),false);
    assert.equal(JSON.stringify(x.row).includes("仍在本機"),false);
    await x.db.restore(x.db.preview(older));
    assert.equal((await x.display()).dirty,true);
    assert.equal(x.row.payload.copies.length,2);
    await x.run({automatic:true});
    assert.deepEqual(x.row.payload.deleted.copies,["b"]);
    await x.db.undo();
    assert.deepEqual(x.db.backup().data,saved.data);
    assert.equal(await x.run({automatic:true}),"conflict");
    assert.deepEqual(x.row.payload.deleted.copies,["b"]);
    x.choose=conflicts=>Object.fromEntries(conflicts.map(item=>[item.id,"local"]));
    await x.run();
    assert.deepEqual(x.row.payload.deleted.copies,[]);
    assert.equal(x.row.payload.copies.length,2);
});

test("Rejection on read, damaged metadata and a revision rollback cannot mutate local books or send a replacement",async()=>{
    const x=await fixture();
    await x.save([copy("a")]);
    await x.run();
    for (const row of [null,{...x.row,user_id:"someone-else"},{...x.row,payload:S.empty()},{...x.row,revision:0}]) {
        x.row=row;
        await assert.rejects(x.run(),/無法核對/);
    }
    x.vault.cloud=null;
    await assert.rejects(x.run(),/無法核對/);
    await x.save([copy("a",6000)]);
    assert.equal(x.db.backup().data.books.copies[0].cents,6000);
    assert.equal(x.vault.cloud,null);
    assert.equal(x.writes.length,1);
});

test("Changing login during consent or before applying a remote copy never publishes or adopts that account",async()=>{
    const x=await fixture();
    await x.save([copy("mine")]);
    let changed=false;
    x.consent=()=>{changed=true;return true;};
    x.verify=()=>{if(changed) throw Error("login changed");};
    await assert.rejects(x.run(),/login changed/);
    assert.equal(x.writes.length,0);
    assert.equal(x.vault.cloud,undefined);
    changed=false;
    x.row={user_id:owner.userId,revision:1,payload:packet([copy("mine"),copy("theirs")])};
    await assert.rejects(x.run(),/login changed/);
    assert.equal(x.rows().length,1);
});

test("The same profile in another tab can pause without invalidating a local editor or losing the pause",async()=>{
    const x=await fixture();
    await x.save([copy("mine")]);
    await x.run();
    const start=await x.db.cloudSnapshot();
    const tab=Store.create(x.vault,modules);
    await tab.load();
    await Cloud.pause(tab,noop);
    await assert.rejects(x.db.saveCloud(start,start.checkpoint,null,noop),/其他操作/);
    await x.save([copy("mine",3200)]);
    assert.equal((await x.display()).enabled,false);
    assert.equal(await x.run({automatic:true}),"disabled");
    assert.equal(x.writes.length,1);
});

test("A legacy writer cannot remove the owner, create a second opt-in or resurrect a deleted purchase",async()=>{
    const x=await fixture();
    await x.save([copy("to-edit"),copy("to-remove")]);
    await x.run();
    assert.ok(!("cloud" in x.vault.stored));
    // Exercise the immutable old writer, not a simulated projection of its fields.
    const old="../releases/series-storage-integration-44/";
    const legacy=require(old+"library-store.js").create(x.vault,{
        hub:require(old+"library-core.js"),books:require(old+"library-books.js"),
        reader:require(old+"library-reader.js"),explore:require(old+"library-explore.js")
    });
    await legacy.load();
    await apply(legacy,[{...legacy.state("books").copies[0],cents:12345}]);
    const db=Store.create(x.vault,modules);
    await db.load();
    assert.deepEqual(await Store.cloudOwner(x.vault),owner);
    assert.equal(Cloud.inspect(await db.cloudSnapshot()).dirty,true);
    await assert.rejects(x.run({db,owner:{...owner,userId:"reader-b"}}),/其他帳號/);
    assert.equal(x.reads,1);
    assert.equal(x.writes.length,1);
    assert.equal(await x.run({db,automatic:true}),"uploaded");
    assert.deepEqual(x.row.payload.copies.map(c=>c.cents),[12345]);
    assert.deepEqual(x.row.payload.deleted.copies,["to-remove"]);
    assert.deepEqual(db.state("books").copies.map(r=>r.id),["to-edit"]);
});

test("Inline preview checkpoints migrate atomically. A detached checkpoint never acts as an empty shelf",async()=>{
    const x=await fixture();
    await x.save([copy("a")]);
    await x.run();
    x.vault.stored.cloud=x.vault.cloud;
    delete x.vault.cloud;
    assert.deepEqual(await Store.cloudOwner(x.vault),owner);
    await assert.rejects(x.run({owner:{...owner,userId:"reader-b"}}),/其他帳號/);
    assert.equal(await x.run({automatic:true}),"current");
    assert.equal(x.vault.stored.cloud,undefined);
    assert.deepEqual(x.vault.cloud.owner,owner);
    x.vault.stored.cloud={...x.vault.cloud,owner:{...owner,userId:"other"}};
    await assert.rejects(x.run(),/其他操作/);
    await assert.rejects(Store.cloudOwner(x.vault),/其他操作/);
    delete x.vault.stored;
    const db=Store.create(x.vault,modules);
    await assert.rejects(db.load(),/其他操作/);
    await assert.rejects(x.run({db,automatic:true}),/其他操作/);
    assert.equal(x.writes.length,1);
    assert.deepEqual(x.row.payload.deleted.copies,[]);
});

test("Invalid imported text stays editable and exportable without a pending upload, and emoji round-trip",async()=>{
    const x=await fixture();
    await x.save([copy("origin")]);
    await x.run();
    const original=structuredClone(x.row);
    const bookmark={id:"note",title:"舊書房",region:"TW",edition:"一般版",position:"page",location:"4"};
    const change=note=>x.db.save("books",{...x.db.state("books"),bookmarks:[{...bookmark,note}]});
    for (const bad of ["a\u0000b","x\ud800y","\udc00"]) {
        await change(bad);
        await assert.rejects(x.run({automatic:true}),/「舊書房」的書籤筆記/);
        assert.deepEqual(x.row,original);
        assert.equal(x.vault.cloud.pending,null);
        assert.equal(x.db.preview(JSON.stringify(x.db.backup())).data.books.bookmarks[0].note,bad);
        assert.equal((await x.display()).dirty,true);
    }
    await change("📚 讀到花開 🌸");
    assert.equal(await x.run({automatic:true}),"uploaded");
    assert.equal(x.row.payload.bookmarks[0].note,"📚 讀到花開 🌸");
    assert.equal(x.row.revision,2);
    assert.equal(x.writes.length,2);
});
